"""Bounded XLSX decoding for the local synthetic preview; no business rules here."""
import json
import re
import sys
from datetime import date, datetime
from io import BytesIO
from xml.etree import ElementTree as ET
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

from openpyxl import load_workbook
from openpyxl.utils.datetime import WINDOWS_EPOCH

MAX_FILE = 2 * 1024**2
MAX_EXPANDED = 8 * 1024**2
MAX_ROWS = 10_000
SHEETS = {'LOTE': 6, 'CONTA': 4, 'TITULO': 10, 'COMPROMISSO': 4}
DATES = {'LOTE': 'C', 'CONTA': 'D', 'TITULO': 'DH', 'COMPROMISSO': ''}
MONEY = {'LOTE': '', 'CONTA': 'C', 'TITULO': 'EF', 'COMPROMISSO': 'BC'}
MAIN = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
SHEET_PART = r'xl/worksheets/sheet[1-9][0-9]*\.xml'
PARTS = {'[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels',
         'xl/styles.xml', 'xl/sharedStrings.xml', 'xl/theme/theme1.xml', 'docProps/core.xml', 'docProps/app.xml'}
WORKBOOK_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml'


class Refuse(Exception):
    def __init__(self, reason, origin=None):
        self.issue = {'origin': origin, 'reason': reason}


def require(ok, reason='xlsx_invalido', origin=None):
    if not ok:
        raise Refuse(reason, origin)


def inspect_package(content):
    parts = {}
    with ZipFile(BytesIO(content)) as archive:
        entries = archive.infolist()
        require(len(entries) <= 32 and sum(entry.file_size for entry in entries) <= MAX_EXPANDED,
                'xlsx_limite_pacote')
        names = set()
        for entry in entries:
            name = entry.orig_filename
            require(name == entry.filename and name not in names)
            names.add(name)
            require('vbaproject' not in name.lower(), 'xlsx_macro')
            require(not name.lower().startswith('xl/externallinks/'), 'xlsx_vinculo_externo')
            # A closed part list also excludes traversal, embeddings and sheet relationships.
            require(name in PARTS or re.fullmatch(SHEET_PART, name), 'xlsx_parte_nao_suportada')
            require(not entry.flag_bits & 1 and entry.compress_type in (ZIP_STORED, ZIP_DEFLATED),
                    'xlsx_pacote_nao_suportado')
            xml = archive.read(entry).decode('utf-8-sig')
            require('\x00' not in xml and '<!DOCTYPE' not in xml and '<!ENTITY' not in xml,
                    'xlsx_xml_nao_suportado')
            decl = re.match(r'<\?xml\s+([^?]*)\?>', xml)
            encoding = re.search(r'''\bencoding\s*=\s*["']([^"']+)["']''', decl[1]) if decl else None
            require(not encoding or encoding[1].lower() == 'utf-8', 'xlsx_xml_nao_suportado')
            parts[name] = ET.fromstring(xml)

    types = [element.get('ContentType', '') for element in parts['[Content_Types].xml']]
    require(not any('macro' in value.lower() or 'vba' in value.lower() for value in types), 'xlsx_macro')
    require([element.get('PartName') for element in parts['[Content_Types].xml']
             if element.get('ContentType') == WORKBOOK_TYPE] == ['/xl/workbook.xml'])
    require(not any(rel.get('TargetMode', 'Internal') != 'Internal' or rel.get('Type', '').endswith('/externalLink')
                    for name in ('_rels/.rels', 'xl/_rels/workbook.xml.rels') for rel in parts[name]),
            'xlsx_vinculo_externo')
    # Every relationship must target a real, approved package member without path normalization.
    rels = {}
    for rel_set, prefix in (('_rels/.rels', ''), ('xl/_rels/workbook.xml.rels', 'xl/')):
        ids = set()
        for rel in parts[rel_set]:
            target, ident = rel.get('Target', ''), rel.get('Id')
            part = target[1:] if target.startswith('/') else prefix + target
            require(ident and ident not in ids and part in parts)
            ids.add(ident)
            if prefix and rel.get('Type') == f'{OFFICE}/worksheet':
                require(re.fullmatch(SHEET_PART, part))
                rels[ident] = part
    return parts, rels


def inspect_sheets(parts, rels):
    book = parts['xl/workbook.xml']
    require(book.tag == MAIN + 'workbook')
    require(not any(node.tag in (MAIN + 'definedNames', MAIN + 'externalReferences') and len(node) for node in book),
            'xlsx_layout_nao_suportado')
    sheets = {}
    targets = set()
    row_count = 0
    for node in book.findall(f'{MAIN}sheets/{MAIN}sheet'):
        name = node.get('name', '')
        require(name in SHEETS and name not in sheets and node.get('state', 'visible') == 'visible',
                'xlsx_abas_invalidas')
        part = rels[node.attrib[f'{{{OFFICE}}}id']]
        require(part not in targets, 'xlsx_abas_invalidas')
        targets.add(part)
        sheet = parts[part]
        require(sheet.tag == MAIN + 'worksheet')
        require(not any(sheet.find(MAIN + tag) is not None for tag in ('mergeCells', 'hyperlinks', 'extLst')),
                'xlsx_layout_nao_suportado', {'sheet': name})
        require(all(col.get('hidden', '0') in ('0', 'false') for col in sheet.findall(f'{MAIN}cols/{MAIN}col')),
                'xlsx_layout_nao_suportado', {'sheet': name})
        data = sheet.findall(MAIN + 'sheetData')
        require(len(data) == 1)
        rows = {}
        last = 0
        for row in data[0]:
            require(row.tag == MAIN + 'row' and re.fullmatch(r'[1-9][0-9]{0,6}', row.get('r', '')))
            number = int(row.attrib['r'])
            row_count += 1
            require(number <= MAX_ROWS and row_count <= MAX_ROWS, 'xlsx_limite_linhas')
            require(number > last)
            require(row.get('hidden', '0') in ('0', 'false'), 'xlsx_layout_nao_suportado',
                    {'sheet': name, 'row': number})
            last = number
            cells = {}
            for cell in row:
                match = re.fullmatch(r'([A-Z])([1-9][0-9]{0,6})', cell.get('r', ''))
                require(cell.tag == MAIN + 'c' and match and int(match[2]) == number,
                        'xlsx_celula_nao_suportada', {'sheet': name, 'row': number})
                assert match is not None
                col = match[1]
                origin = {'sheet': name, 'row': number, 'column': col}
                require(cell.find(MAIN + 'f') is None, 'xlsx_formula', origin)
                require(ord(col) - ord('A') < SHEETS[name] and col not in cells, 'xlsx_celula_nao_suportada', origin)
                cells[col] = (cell.get('t', 'n'), cell.findtext(MAIN + 'v'))
            if cells:
                rows[number] = cells
        sheets[name] = rows
    require('LOTE' in sheets and targets == {name for name in parts if re.fullmatch(SHEET_PART, name)},
            'xlsx_abas_invalidas')
    require(list(sheets['LOTE']) == [1], 'xlsx_abas_invalidas')
    return sheets


def cell_text(value, kind, raw, name, origin, epoch):
    if kind in ('s', 'inlineStr') and isinstance(value, str):
        return value
    if kind in ('n', 'inlineStr') and raw is None and value is None:
        return ''
    column = origin['column']
    if column in DATES[name] and isinstance(value, date) and raw:
        if kind == 'd':
            require(re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}', raw), 'xlsx_data_nao_suportada', origin)
            return raw
        if kind == 'n':
            require(re.fullmatch(r'[1-9][0-9]*(?:\.0+)?', raw) and
                    not (epoch == WINDOWS_EPOCH and raw.split('.')[0] == '60'), 'xlsx_data_nao_suportada', origin)
            return (value.date() if isinstance(value, datetime) else value).isoformat()
    if column in MONEY[name] and kind == 'n' and raw and re.fullmatch(r'-?[0-9]+(?:\.[0-9]+)?', raw):
        # Carry the literal digits to CSV's cent validator; never round or use a float's value.
        require(type(value) in (int, float), 'xlsx_celula_nao_suportada', origin)
        return raw.replace('.', ',')
    raise Refuse('xlsx_celula_nao_suportada', origin)


def records_from(content, sheets):
    workbook = load_workbook(BytesIO(content), read_only=True, data_only=False, keep_links=False)
    records = []
    size = 0
    try:
        require(set(workbook.sheetnames) == set(sheets), 'xlsx_abas_invalidas')
        for name, width in SHEETS.items():
            if name not in sheets or not sheets[name]:
                continue
            rows = sheets[name]
            for number, row in enumerate(workbook[name].iter_rows(min_row=1, max_row=max(rows), min_col=1,
                                                                 max_col=width, values_only=True), 1):
                if number not in rows:
                    continue
                cells = []
                for index, value in enumerate(row):
                    col = chr(ord('A') + index)
                    kind, raw = rows[number].get(col, ('n', None))
                    text = cell_text(value, kind, raw, name, {'sheet': name, 'row': number, 'column': col},
                                     workbook.epoch)
                    size += len(text.encode('utf-8')) + text.count('"') + 3
                    require(size <= MAX_FILE, 'xlsx_limite_bytes')
                    cells.append(text)
                if any(cells):
                    size += len(name) + 3
                    require(size <= MAX_FILE, 'xlsx_limite_bytes')
                    records.append({'sheet': name, 'row': number, 'cells': cells})
        return records
    finally:
        workbook.close()


def read(path):
    try:
        with open(path, 'rb') as source:
            content = source.read(MAX_FILE + 1)
        require(len(content) <= MAX_FILE, 'xlsx_limite_bytes')
        require(content.startswith(b'PK\x03\x04'))
        parts, rels = inspect_package(content)
        sheets = inspect_sheets(parts, rels)
        return {'records': records_from(content, sheets)}
    except Refuse as problem:
        return {'issue': problem.issue}
    except Exception:
        # Library errors may quote file paths or raw cells; return only a stable reason.
        return {'issue': {'origin': None, 'reason': 'xlsx_invalido'}}


if __name__ == '__main__':
    print(json.dumps(read(sys.argv[1])))
