import { berufErkennen, berufSymbol } from './berufe';

describe('Berufe', () => {
  it('erkennt Berufe am Wortanfang, auch in längeren Texten', () => {
    expect(berufSymbol('Программист')).toBe('💻');
    expect(berufSymbol('IT-специалист')).toBe('💻');
    expect(berufSymbol('Главный врач')).toBe('💉');
    expect(berufSymbol('Школьник')).toBe('📚');
    expect(berufSymbol('ученица 5 класса')).toBe('📚');
    expect(berufSymbol('Учитель математики')).toBe('🧑‍🏫');
    expect(berufSymbol('Учёный-химик')).toBe('🔬');
    expect(berufSymbol('системный администратор')).toBe('💻');
    expect(berufErkennen('Шеф-повар')?.name).toBe('Повар');
  });

  it('unbekannter Beruf: Aktentasche; ohne Beruf: kein Symbol', () => {
    expect(berufSymbol('Астронавт')).toBe('💼');
    expect(berufSymbol('')).toBeUndefined();
    expect(berufSymbol(undefined)).toBeUndefined();
  });
});
