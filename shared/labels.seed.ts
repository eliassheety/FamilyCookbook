// Default label list (seeded into labels/{id} with status 'active').
// Ids are stable slugs — never rename an id once recipes use it.
import type { Lang, LabelCategory } from './types';

export interface SeedLabel {
  id: string;
  category: LabelCategory;
  names: Record<Lang, string>;
}

export const DEFAULT_LABELS: SeedLabel[] = [
  // ── type ──
  { id: 'main-course', category: 'type', names: { de: 'Hauptgericht', en: 'Main course', ar: 'طبق رئيسي' } },
  { id: 'starter', category: 'type', names: { de: 'Vorspeise', en: 'Starter', ar: 'مقبّلات' } },
  { id: 'mezze', category: 'type', names: { de: 'Mezze', en: 'Mezze', ar: 'مازة' } },
  { id: 'soup', category: 'type', names: { de: 'Suppe', en: 'Soup', ar: 'شوربة' } },
  { id: 'salad', category: 'type', names: { de: 'Salat', en: 'Salad', ar: 'سلطة' } },
  { id: 'side-dish', category: 'type', names: { de: 'Beilage', en: 'Side dish', ar: 'طبق جانبي' } },
  { id: 'breakfast', category: 'type', names: { de: 'Frühstück', en: 'Breakfast', ar: 'فطور' } },
  { id: 'bread-baking', category: 'type', names: { de: 'Brot & Gebäck', en: 'Bread & baking', ar: 'خبز ومعجّنات' } },
  { id: 'sweets', category: 'type', names: { de: 'Süßes', en: 'Sweets', ar: 'حلويات' } },
  { id: 'cake', category: 'type', names: { de: 'Kuchen & Torten', en: 'Cakes & tarts', ar: 'كيك وتورتات' } },
  { id: 'cookies', category: 'type', names: { de: 'Kekse & Plätzchen', en: 'Cookies & biscuits', ar: 'بسكويت' } },
  { id: 'dessert', category: 'type', names: { de: 'Nachspeise', en: 'Dessert', ar: 'تحلية' } },
  { id: 'snack', category: 'type', names: { de: 'Snack', en: 'Snack', ar: 'وجبة خفيفة' } },
  { id: 'sauce-dip', category: 'type', names: { de: 'Sauce & Dip', en: 'Sauces & dips', ar: 'صلصات وتغميسات' } },
  { id: 'drink', category: 'type', names: { de: 'Getränk', en: 'Drink', ar: 'مشروبات' } },

  // ── cuisine ──
  { id: 'austrian', category: 'cuisine', names: { de: 'Österreichisch', en: 'Austrian', ar: 'مطبخ نمساوي' } },
  { id: 'german', category: 'cuisine', names: { de: 'Deutsch', en: 'German', ar: 'مطبخ ألماني' } },
  { id: 'lebanese', category: 'cuisine', names: { de: 'Libanesisch', en: 'Lebanese', ar: 'مطبخ لبناني' } },
  { id: 'middle-eastern', category: 'cuisine', names: { de: 'Orientalisch', en: 'Middle Eastern', ar: 'مطبخ شرق أوسطي' } },
  { id: 'italian', category: 'cuisine', names: { de: 'Italienisch', en: 'Italian', ar: 'مطبخ إيطالي' } },
  { id: 'french', category: 'cuisine', names: { de: 'Französisch', en: 'French', ar: 'مطبخ فرنسي' } },
  { id: 'greek', category: 'cuisine', names: { de: 'Griechisch', en: 'Greek', ar: 'مطبخ يوناني' } },
  { id: 'turkish', category: 'cuisine', names: { de: 'Türkisch', en: 'Turkish', ar: 'مطبخ تركي' } },
  { id: 'asian', category: 'cuisine', names: { de: 'Asiatisch', en: 'Asian', ar: 'مطبخ آسيوي' } },
  { id: 'indian', category: 'cuisine', names: { de: 'Indisch', en: 'Indian', ar: 'مطبخ هندي' } },
  { id: 'mexican', category: 'cuisine', names: { de: 'Mexikanisch', en: 'Mexican', ar: 'مطبخ مكسيكي' } },
  { id: 'american', category: 'cuisine', names: { de: 'Amerikanisch', en: 'American', ar: 'مطبخ أمريكي' } },

  // ── method / appliance ──
  { id: 'airfryer', category: 'method', names: { de: 'Airfryer', en: 'Air fryer', ar: 'قلّاية هوائية' } },
  { id: 'oven', category: 'method', names: { de: 'Backofen', en: 'Oven', ar: 'في الفرن' } },
  { id: 'stovetop', category: 'method', names: { de: 'Herd', en: 'Stovetop', ar: 'على النار' } },
  { id: 'grill', category: 'method', names: { de: 'Gegrillt', en: 'Grilled', ar: 'مشاوي' } },
  { id: 'bbq', category: 'method', names: { de: 'BBQ & Smoker', en: 'BBQ & smoking', ar: 'باربكيو وتدخين' } },
  { id: 'thermomix', category: 'method', names: { de: 'Thermomix', en: 'Thermomix', ar: 'ثيرمومكس' } },
  { id: 'slow-cooker', category: 'method', names: { de: 'Slow Cooker', en: 'Slow cooker', ar: 'طنجرة الطهي البطيء' } },
  { id: 'no-cook', category: 'method', names: { de: 'Ohne Kochen', en: 'No-cook', ar: 'بدون طبخ' } },
  { id: 'one-pot', category: 'method', names: { de: 'One-Pot', en: 'One-pot', ar: 'طبخة بقدر واحد' } },

  // ── diet ──
  { id: 'vegetarian', category: 'diet', names: { de: 'Vegetarisch', en: 'Vegetarian', ar: 'نباتي' } },
  { id: 'vegan', category: 'diet', names: { de: 'Vegan', en: 'Vegan', ar: 'نباتي صِرف' } },
  { id: 'meat', category: 'diet', names: { de: 'Fleisch', en: 'Meat', ar: 'لحوم' } },
  { id: 'chicken', category: 'diet', names: { de: 'Huhn', en: 'Chicken', ar: 'دجاج' } },
  { id: 'fish', category: 'diet', names: { de: 'Fisch & Meeresfrüchte', en: 'Fish & seafood', ar: 'سمك وثمار البحر' } },
  { id: 'gluten-free', category: 'diet', names: { de: 'Glutenfrei', en: 'Gluten-free', ar: 'خالٍ من الغلوتين' } },
  { id: 'lactose-free', category: 'diet', names: { de: 'Laktosefrei', en: 'Lactose-free', ar: 'خالٍ من اللاكتوز' } },

  // ── occasion / season ──
  { id: 'christmas', category: 'occasion', names: { de: 'Weihnachten', en: 'Christmas', ar: 'عيد الميلاد المجيد' } },
  { id: 'easter', category: 'occasion', names: { de: 'Ostern', en: 'Easter', ar: 'عيد الفصح' } },
  { id: 'ramadan', category: 'occasion', names: { de: 'Ramadan', en: 'Ramadan', ar: 'رمضان' } },
  { id: 'eid', category: 'occasion', names: { de: 'Eid (Bayram)', en: 'Eid', ar: 'العيد' } },
  { id: 'summer', category: 'occasion', names: { de: 'Sommer', en: 'Summer', ar: 'صيفي' } },
  { id: 'winter', category: 'occasion', names: { de: 'Winter', en: 'Winter', ar: 'شتوي' } },
  { id: 'party', category: 'occasion', names: { de: 'Party & Buffet', en: 'Party & buffet', ar: 'حفلات وبوفيه' } },
  { id: 'birthday', category: 'occasion', names: { de: 'Geburtstag', en: 'Birthday', ar: 'عيد ميلاد' } },
  { id: 'kids-favourite', category: 'occasion', names: { de: 'Kinderliebling', en: "Kids' favourite", ar: 'المفضّل عند الأطفال' } },

  // ── effort ──
  { id: 'quick', category: 'effort', names: { de: 'Schnell', en: 'Quick', ar: 'سريع' } },
  { id: 'weekday', category: 'effort', names: { de: 'Alltagsküche', en: 'Weeknight', ar: 'وجبات يومية' } },
  { id: 'elaborate', category: 'effort', names: { de: 'Aufwendig', en: 'Elaborate', ar: 'يحتاج وقتاً وجهداً' } },
  { id: 'make-ahead', category: 'effort', names: { de: 'Gut vorzubereiten', en: 'Make-ahead', ar: 'يُحضَّر مسبقاً' } },

  // ── main ingredient ──
  { id: 'potatoes', category: 'ingredient', names: { de: 'Kartoffeln / Erdäpfel', en: 'Potatoes', ar: 'بطاطا' } },
  { id: 'pasta', category: 'ingredient', names: { de: 'Nudeln & Pasta', en: 'Pasta', ar: 'معكرونة' } },
  { id: 'rice', category: 'ingredient', names: { de: 'Reis', en: 'Rice', ar: 'أرز' } },
  { id: 'lentils', category: 'ingredient', names: { de: 'Linsen', en: 'Lentils', ar: 'عدس' } },
  { id: 'chickpeas', category: 'ingredient', names: { de: 'Kichererbsen', en: 'Chickpeas', ar: 'حمّص' } },
  { id: 'bulgur', category: 'ingredient', names: { de: 'Bulgur', en: 'Bulgur', ar: 'برغل' } },
  { id: 'eggplant', category: 'ingredient', names: { de: 'Melanzani', en: 'Aubergine', ar: 'باذنجان' } },
  { id: 'minced-meat', category: 'ingredient', names: { de: 'Faschiertes', en: 'Minced meat', ar: 'لحمة مفرومة' } },
  { id: 'chocolate', category: 'ingredient', names: { de: 'Schokolade', en: 'Chocolate', ar: 'شوكولاتة' } },
];
