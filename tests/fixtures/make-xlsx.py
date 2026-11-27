"""Regenerate the frozen synthetic workbooks with openpyxl 3.1.5."""
import csv
import sys
from datetime import date
from pathlib import Path
from zipfile import ZipFile

from openpyxl import Workbook
from openpyxl.utils.datetime import CALENDAR_MAC_1904

HERE = Path(__file__).parent
SHEETS = ('LOTE', 'CONTA', 'TITULO', 'COMPROMISSO')


def from_csv(stem):
    book = Workbook()
    del book['Sheet']
    for name in SHEETS:
        book.create_sheet(name)
    with (HERE / f'{stem}.csv').open(encoding='utf-8', newline='') as source:
        for kind, *fields in csv.reader(source, delimiter=';'):
            book[kind].append(fields)
    return book


def frozen():
    book = from_csv('import-synthetic')
    book['CONTA'].insert_rows(1)
    book['LOTE']['C1'] = date(2024, 2, 29)
    book['TITULO']['E1'] = 120.5
    book.save(HERE / 'import-synthetic.xlsx')
    book['TITULO']['F2'] = '=1+1'
    book.save(HERE / 'import-formula.xlsx')
    from_csv('import-xlsx-diagnostics').save(HERE / 'import-xlsx-diagnostics.xlsx')


def controls(directory):
    def save(book, name):
        path = directory / f'import-{name}.xlsx'
        book.save(path)
        return path

    stem = 'import-synthetic'
    book = from_csv(stem)
    book['TITULO'].sheet_state = 'hidden'
    save(book, 'hidden')
    book['TITULO'].sheet_state = 'visible'
    book['CONTA'].row_dimensions[1].hidden = True
    save(book, 'hidden-row')
    book['CONTA'].row_dimensions[1].hidden = False
    book.create_sheet('EXTRA')
    save(book, 'extra-sheet')
    del book['EXTRA']
    for name, marker in [('macro', 'xl/vbaProject.bin'), ('external', 'xl/externalLinks/externalLink1.xml')]:
        with ZipFile(save(book, name), 'a') as archive:
            archive.writestr(marker, 'synthetic marker; no code or link')
    with ZipFile(save(book, 'expanded-limit'), 'a') as archive:
        archive.writestr('synthetic-padding.xml', b'0' * (8 * 1024**2), compress_type=8)
    (directory / 'import-byte-limit.xlsx').write_bytes(b'0' * (2 * 1024**2 + 1))
    book['CONTA'].merge_cells('A2:B2')
    save(book, 'merged')
    book['CONTA'].unmerge_cells('A2:B2')
    book['CONTA']['A10001'] = 'SYNTHETIC'
    save(book, 'oversized-row')
    del book['CONTA']['A10001']
    book['TITULO']['C1'] = 1
    save(book, 'numeric-id')
    book['TITULO']['C1'] = '01'
    book['LOTE']['C1'] = 60
    book['LOTE']['C1'].number_format = 'yyyy-mm-dd'
    save(book, 'date-serial-60')
    book.epoch = CALENDAR_MAC_1904
    book['LOTE']['C1'] = date(2024, 2, 29)
    save(book, 'date-1904')
    book['TITULO']['E1'] = 120.501
    save(book, 'excess-precision')


if __name__ == '__main__':
    frozen() if len(sys.argv) == 1 else controls(Path(sys.argv[1]))
