const small = ['zero','um','dois','três','quatro','cinco','seis','sete','oito','nove','dez','onze','doze','treze','catorze','quinze','dezesseis','dezessete','dezoito','dezenove'];
const tens = ['','','vinte','trinta','quarenta','cinquenta','sessenta','setenta','oitenta','noventa'];
const hundreds = ['','cento','duzentos','trezentos','quatrocentos','quinhentos','seiscentos','setecentos','oitocentos','novecentos'];
const scales = [['',''],['mil','mil'],['milhão','milhões'],['bilhão','bilhões'],['trilhão','trilhões']];

export function money(cents: number | bigint): string {
  const value = BigInt(cents);
  const abs = value < 0n ? -value : value;
  return `${value < 0n ? '-' : ''}R$ ${(abs / 100n).toLocaleString('pt-BR')},${String(abs % 100n).padStart(2,'0')}`;
}

function group(n: number): string {
  if (n < 20) return small[n];
  if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? ` e ${small[n % 10]}` : '');
  if (n === 100) return 'cem';
  return hundreds[Math.floor(n / 100)] + (n % 100 ? ` e ${group(n % 100)}` : '');
}

function quantity(n: number): string {
  const pieces: {n:number; text:string}[] = [];
  for (let level=0; n; level++, n = Math.floor(n / 1000)) {
    const chunk = n % 1000;
    if (!chunk) continue;
    const scale = scales[level][chunk === 1 ? 0 : 1];
    pieces.unshift({n:chunk, text:level === 1 && chunk === 1 ? 'mil' : [group(chunk),scale].filter(Boolean).join(' ')});
  }
  return pieces.map((part,i) => `${i ? (i === pieces.length-1 && (part.n < 100 || part.n % 100 === 0) ? ' e ' : ' ') : ''}${part.text}`).join('');
}

export function words(cents: number): string {
  const abs = BigInt(Math.abs(cents));
  const whole = Number(abs / 100n), fraction = Number(abs % 100n);
  const reals = whole ? `${quantity(whole)}${whole === 1 ? ' real' : whole % 1_000_000 === 0 ? ' de reais' : ' reais'}` : '';
  const change = fraction ? `${group(fraction)} ${fraction === 1 ? 'centavo' : 'centavos'}` : '';
  const text = (cents < 0 ? 'menos ' : '') + ([reals,change].filter(Boolean).join(' e ') || 'zero reais');
  return text[0].toUpperCase() + text.slice(1);
}
