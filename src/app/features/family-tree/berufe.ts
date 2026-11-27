/**
 * Berufe mit Symbol für die Karte im Baum.
 * Der Beruf ist ein freier Text; das Symbol wird über Wortanfänge erkannt
 * ("главный врач" → Врач, "IT-специалист" → Программист). Die Namen dienen auch als Vorschläge im Eingabefeld.
 */
export interface Beruf {
  name: string;
  symbol: string;
  /** Wortanfänge (klein geschrieben); mit Leerzeichen = muss so im Text vorkommen */
  stichwoerter: string[];
}

export const BERUFE: Beruf[] = [
  { name: 'Программист', symbol: '💻', stichwoerter: ['программ', 'разработ', 'it', 'айти', 'веб', 'developer', 'programmer', 'software', 'devops', 'тестиров', 'сисадмин', 'системный админ'] },
  { name: 'Школьник', symbol: '📚', stichwoerter: ['школьн', 'ученик', 'ученица', 'учащ'] },
  { name: 'Студент', symbol: '🎓', stichwoerter: ['студент', 'магистрант', 'аспирант'] },
  { name: 'Врач', symbol: '💉', stichwoerter: ['врач', 'доктор', 'медик', 'хирург', 'терапевт', 'педиатр', 'кардиолог', 'невролог', 'гинеколог', 'окулист', 'офтальмолог', 'лор', 'уролог', 'анестезиолог'] },
  { name: 'Медсестра', symbol: '🩺', stichwoerter: ['медсест', 'медбрат', 'фельдшер', 'санитар', 'акушер'] },
  { name: 'Стоматолог', symbol: '🦷', stichwoerter: ['стоматолог', 'зубн', 'дантист'] },
  { name: 'Фармацевт', symbol: '💊', stichwoerter: ['фармацевт', 'провизор', 'аптек'] },
  { name: 'Ветеринар', symbol: '🐾', stichwoerter: ['ветеринар'] },
  { name: 'Учитель', symbol: '🧑‍🏫', stichwoerter: ['учител', 'преподават', 'педагог', 'воспитател', 'репетитор', 'профессор', 'доцент', 'лектор'] },
  { name: 'Учёный', symbol: '🔬', stichwoerter: ['учён', 'ученый', 'научн', 'исследоват', 'химик', 'биолог', 'физик', 'лаборант', 'математик'] },
  { name: 'Инженер', symbol: '⚙️', stichwoerter: ['инженер', 'технолог', 'конструктор'] },
  { name: 'Архитектор', symbol: '📐', stichwoerter: ['архитект', 'проектировщ'] },
  { name: 'Строитель', symbol: '🏗️', stichwoerter: ['строител', 'прораб', 'каменщ', 'штукатур', 'маляр', 'бетонщ'] },
  { name: 'Плотник', symbol: '🔨', stichwoerter: ['плотник', 'столяр', 'мебельщ'] },
  { name: 'Механик', symbol: '🔧', stichwoerter: ['механик', 'слесар', 'автомеханик', 'автослесар', 'сантехник', 'мастер по ремонту'] },
  { name: 'Электрик', symbol: '⚡', stichwoerter: ['электрик', 'электромонт', 'энергетик'] },
  { name: 'Сварщик', symbol: '🔥', stichwoerter: ['сварщ'] },
  { name: 'Водитель', symbol: '🚗', stichwoerter: ['водител', 'шофер', 'шофёр', 'таксист', 'дальнобой', 'машинист', 'тракторист'] },
  { name: 'Пилот', symbol: '✈️', stichwoerter: ['пилот', 'лётчик', 'летчик', 'стюард', 'бортпровод', 'авиа'] },
  { name: 'Моряк', symbol: '⚓', stichwoerter: ['моряк', 'капитан', 'матрос', 'штурман'] },
  { name: 'Логист / курьер', symbol: '📦', stichwoerter: ['логист', 'курьер', 'кладовщ', 'склад', 'экспедитор', 'грузчик'] },
  { name: 'Полицейский', symbol: '👮', stichwoerter: ['полиц', 'милиц', 'следовател', 'инспектор'] },
  { name: 'Военный', symbol: '🎖️', stichwoerter: ['военн', 'солдат', 'офицер', 'сержант', 'генерал', 'полковник', 'майор', 'лейтенант', 'армия', 'пограничн'] },
  { name: 'Пожарный', symbol: '🚒', stichwoerter: ['пожарн', 'спасател'] },
  { name: 'Юрист', symbol: '⚖️', stichwoerter: ['юрист', 'адвокат', 'судья', 'нотариус', 'прокурор', 'юрисконсульт'] },
  { name: 'Бухгалтер', symbol: '📊', stichwoerter: ['бухгалт', 'экономист', 'финанс', 'аудитор', 'аналитик'] },
  { name: 'Банкир', symbol: '🏦', stichwoerter: ['банк', 'кассир банка'] },
  { name: 'Менеджер', symbol: '💼', stichwoerter: ['менеджер', 'директор', 'руковод', 'начальник', 'управля', 'администратор', 'офис', 'секретар', 'hr', 'кадров'] },
  { name: 'Предприниматель', symbol: '📈', stichwoerter: ['предприним', 'бизнес', 'коммерсант', 'владелец'] },
  { name: 'Продавец', symbol: '🛒', stichwoerter: ['продав', 'торгов', 'кассир', 'консультант', 'мерчендайзер'] },
  { name: 'Повар', symbol: '🍳', stichwoerter: ['повар', 'кулинар', 'пекар', 'кондитер', 'шеф'] },
  { name: 'Официант', symbol: '🍽️', stichwoerter: ['официант', 'бармен', 'бариста', 'ресторан', 'гостиниц', 'отел'] },
  { name: 'Фермер', symbol: '🌾', stichwoerter: ['фермер', 'дехкан', 'агроном', 'садовод', 'колхоз', 'сельск', 'пчеловод', 'животновод', 'чабан', 'пастух'] },
  { name: 'Швея', symbol: '🧵', stichwoerter: ['шве', 'портн', 'закройщ', 'вышив', 'ткач'] },
  { name: 'Парикмахер', symbol: '✂️', stichwoerter: ['парикмах', 'стилист', 'барбер', 'визажист', 'косметолог', 'маникюр'] },
  { name: 'Художник / дизайнер', symbol: '🎨', stichwoerter: ['художн', 'дизайн', 'иллюстрат', 'скульптор'] },
  { name: 'Музыкант', symbol: '🎵', stichwoerter: ['музык', 'певец', 'певица', 'композит', 'пианист', 'гитарист', 'дирижер', 'дирижёр'] },
  { name: 'Актёр', symbol: '🎭', stichwoerter: ['актёр', 'актер', 'актриса', 'артист', 'режисс'] },
  { name: 'Фотограф', symbol: '📷', stichwoerter: ['фотограф', 'видеограф', 'оператор', 'монтаж'] },
  { name: 'Журналист / писатель', symbol: '✍️', stichwoerter: ['журналист', 'писател', 'редактор', 'поэт', 'блогер', 'копирайтер'] },
  { name: 'Переводчик', symbol: '🗣️', stichwoerter: ['переводч', 'лингвист'] },
  { name: 'Спортсмен / тренер', symbol: '⚽', stichwoerter: ['спортсм', 'тренер', 'футбол', 'борец', 'боксер', 'боксёр', 'атлет', 'инструктор'] },
  { name: 'Имам', symbol: '🕌', stichwoerter: ['имам', 'мулла', 'домулло', 'священ', 'богослов'] },
  { name: 'Уборщик', symbol: '🧹', stichwoerter: ['уборщ', 'дворник', 'клининг'] },
  { name: 'Охранник', symbol: '🛡️', stichwoerter: ['охран', 'сторож'] },
  { name: 'Домохозяйка', symbol: '🏠', stichwoerter: ['домохоз', 'хозяйка', 'в декрете', 'декрет'] },
  { name: 'Дошкольник', symbol: '🧸', stichwoerter: ['дошколь', 'детский сад', 'малыш', 'ребёнок', 'ребенок'] },
  { name: 'Пенсионер', symbol: '🧓', stichwoerter: ['пенсион', 'на пенсии'] },
];

/** Symbol für unbekannte Berufe */
export const BERUF_STANDARD_SYMBOL = '💼';

/** Vorschläge für das Eingabefeld "Профессия" */
export const BERUF_VORSCHLAEGE = BERUFE.map(b => b.name);

function normalisieren(text: string): string {
  return text.toLowerCase().replace(/ё/g, 'е').trim();
}

/** Passenden Beruf zum freien Text finden (oder undefined). */
export function berufErkennen(text: string | undefined): Beruf | undefined {
  const t = normalisieren(text ?? '');
  if (!t) return undefined;
  const woerter = t.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return BERUFE.find(b => b.stichwoerter.some(s => {
    const stichwort = normalisieren(s);
    return stichwort.includes(' ') ? t.includes(stichwort) : woerter.some(w => w.startsWith(stichwort));
  }));
}

/** Symbol für die Karte: erkannter Beruf, sonst Aktentasche; ohne Beruf kein Symbol. */
export function berufSymbol(text: string | undefined): string | undefined {
  if (!text?.trim()) return undefined;
  return berufErkennen(text)?.symbol ?? BERUF_STANDARD_SYMBOL;
}
