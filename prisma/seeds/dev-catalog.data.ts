import { UserStatus } from '@prisma/client'
import { VariantsType } from 'src/shared/models/shared-product.model'
import { RoleName } from 'src/shared/constants/role.constant'

export const DEV_SEED_EMAIL_DOMAIN = '@dev.ecommerce.local'
export const DEV_DEFAULT_PASSWORD = process.env.DEV_SEED_PASSWORD ?? 'Dev@123456'
export const SELLER_DEV_PERMISSION_MODULES = ['MANAGE-PRODUCT', 'PRODUCT-TRANSLATIONS'] as const
export const EXPECTED_SELLER_DEV_PERMISSION_COUNT = 9

export type SupportedSeedLanguage = 'en' | 'vi'

export interface DevUserTranslationFixture {
  languageId: SupportedSeedLanguage
  address: string
  description: string
}

export interface DevUserFixture {
  key: string
  email: string
  name: string
  phoneNumber: string
  avatar: string | null
  roleName: (typeof RoleName)[keyof typeof RoleName]
  status: UserStatus
  translations: DevUserTranslationFixture[]
}

export interface DevEntityTranslationFixture {
  languageId: SupportedSeedLanguage
  name: string
  description: string
}

export interface DevBrandFixture {
  key: string
  name: string
  logo: string
  translations: DevEntityTranslationFixture[]
}

export interface DevCategoryFixture {
  key: string
  name: string
  logo: string | null
  parentKey: string | null
  translations: DevEntityTranslationFixture[]
}

export interface DevSKUFixture {
  value: string
  price: number
  stock: number
  image: string
}

export type DevProductPublishSpec =
  { mode: 'published'; offsetDays: number } | { mode: 'draft' } | { mode: 'scheduled'; offsetDays: number }

export interface DevProductFixture {
  key: string
  name: string
  sellerKey: string
  brandKey: string
  categoryKeys: string[]
  publish: DevProductPublishSpec
  basePrice: number
  virtualPrice: number
  images: string[]
  variants: VariantsType
  skus: DevSKUFixture[]
  translations: DevEntityTranslationFixture[]
}

export interface DevCatalogFixtures {
  users: DevUserFixture[]
  brands: DevBrandFixture[]
  categories: DevCategoryFixture[]
  products: DevProductFixture[]
}

const placeholderImg = (label: string, bg = '1e293b', fg = 'f8fafc'): string =>
  `https://placehold.co/600x600/${bg}/${fg}?text=${encodeURIComponent(label)}`

export const DEV_USERS: DevUserFixture[] = [
  {
    key: 'seller1',
    email: `seller1${DEV_SEED_EMAIL_DOMAIN}`,
    name: 'TechNova Official',
    phoneNumber: '0901000101',
    avatar: placeholderImg('TechNova', '0f172a', '38bdf8'),
    roleName: RoleName.Seller,
    status: UserStatus.ACTIVE,
    translations: [
      {
        languageId: 'vi',
        address: '120 Nguyễn Huệ, Quận 1, TP. Hồ Chí Minh',
        description: 'Gian hàng chính hãng chuyên thiết bị điện tử và phụ kiện công nghệ.',
      },
      {
        languageId: 'en',
        address: '120 Nguyen Hue, District 1, Ho Chi Minh City',
        description: 'Official storefront specializing in consumer electronics and tech accessories.',
      },
    ],
  },
  {
    key: 'seller2',
    email: `seller2${DEV_SEED_EMAIL_DOMAIN}`,
    name: 'UrbanStyle Studio',
    phoneNumber: '0901000102',
    avatar: placeholderImg('UrbanStyle', '18181b', 'f472b6'),
    roleName: RoleName.Seller,
    status: UserStatus.ACTIVE,
    translations: [
      {
        languageId: 'vi',
        address: '45 Lê Lợi, Quận Hải Châu, Đà Nẵng',
        description: 'Gian hàng thời trang ứng dụng, giày thể thao và phụ kiện đời sống.',
      },
      {
        languageId: 'en',
        address: '45 Le Loi, Hai Chau District, Da Nang',
        description: 'Contemporary everyday fashion, sneakers, and lifestyle accessories studio.',
      },
    ],
  },
  {
    key: 'client1',
    email: `client1${DEV_SEED_EMAIL_DOMAIN}`,
    name: 'Minh Nguyen',
    phoneNumber: '0901000201',
    avatar: placeholderImg('Minh+Nguyen', '14532d', 'bbf7d0'),
    roleName: RoleName.Client,
    status: UserStatus.ACTIVE,
    translations: [
      {
        languageId: 'vi',
        address: '88 Trần Hưng Đạo, Quận Hoàn Kiếm, Hà Nội',
        description: 'Tài khoản khách hàng mặc định cho kiểm thử local.',
      },
      {
        languageId: 'en',
        address: '88 Tran Hung Dao, Hoan Kiem District, Hanoi',
        description: 'Default active customer account for local development testing.',
      },
    ],
  },
  {
    key: 'inactive',
    email: `inactive${DEV_SEED_EMAIL_DOMAIN}`,
    name: 'Inactive Customer',
    phoneNumber: '0901000202',
    avatar: null,
    roleName: RoleName.Client,
    status: UserStatus.INACTIVE,
    translations: [],
  },
]

export const DEV_BRANDS: DevBrandFixture[] = [
  {
    key: 'apple',
    name: 'Apple',
    logo: placeholderImg('Apple', '111827', 'ffffff'),
    translations: [
      {
        languageId: 'vi',
        name: 'Apple',
        description: 'Thương hiệu điện thoại, máy tính và thiết bị đeo cao cấp.',
      },
      {
        languageId: 'en',
        name: 'Apple',
        description: 'Premium smartphones, laptops, and wearable ecosystem.',
      },
    ],
  },
  {
    key: 'samsung',
    name: 'Samsung',
    logo: placeholderImg('Samsung', '1d4ed8', 'ffffff'),
    translations: [
      {
        languageId: 'vi',
        name: 'Samsung',
        description: 'Tập đoàn điện tử tiêu dùng với hệ sinh thái Galaxy đa dạng.',
      },
      {
        languageId: 'en',
        name: 'Samsung',
        description: 'Consumer electronics leader with the Galaxy device lineup.',
      },
    ],
  },
  {
    key: 'sony',
    name: 'Sony',
    logo: placeholderImg('Sony', '09090b', 'e4e4e7'),
    translations: [
      {
        languageId: 'vi',
        name: 'Sony',
        description: 'Chuyên gia âm thanh chống ồn, tai nghe và thiết bị giải trí.',
      },
      {
        languageId: 'en',
        name: 'Sony',
        description: 'Audio engineering, noise-canceling headphones, and entertainment gear.',
      },
    ],
  },
  {
    key: 'nike',
    name: 'Nike',
    logo: placeholderImg('Nike', '18181b', 'f97316'),
    translations: [
      {
        languageId: 'vi',
        name: 'Nike',
        description: 'Giày thể thao, trang phục tập luyện và balo chính hãng.',
      },
      {
        languageId: 'en',
        name: 'Nike',
        description: 'Athletic footwear, performance apparel, and everyday carry.',
      },
    ],
  },
  {
    key: 'uniqlo',
    name: 'Uniqlo',
    logo: placeholderImg('Uniqlo', 'dc2626', 'ffffff'),
    // Intentionally EN-only to test ?lang=vi empty translation behavior
    translations: [
      {
        languageId: 'en',
        name: 'Uniqlo',
        description: 'Japanese LifeWear basics designed for everyday comfort.',
      },
    ],
  },
]

export const DEV_CATEGORIES: DevCategoryFixture[] = [
  // Root categories (level 1)
  {
    key: 'electronics',
    name: 'Electronics',
    logo: placeholderImg('Electronics', '0f172a', '38bdf8'),
    parentKey: null,
    translations: [
      {
        languageId: 'vi',
        name: 'Thiết bị điện tử',
        description: 'Điện thoại, máy tính xách tay và thiết bị âm thanh.',
      },
      {
        languageId: 'en',
        name: 'Electronics',
        description: 'Smartphones, laptops, and personal audio devices.',
      },
    ],
  },
  {
    key: 'fashion',
    name: 'Fashion',
    logo: placeholderImg('Fashion', '4c1d95', 'f5d0fe'),
    parentKey: null,
    translations: [
      {
        languageId: 'vi',
        name: 'Thời trang',
        description: 'Áo thun, giày thể thao và balo thời trang hằng ngày.',
      },
      {
        languageId: 'en',
        name: 'Fashion',
        description: 'Everyday apparel, sneakers, and bags.',
      },
    ],
  },
  {
    key: 'accessories',
    name: 'Accessories',
    logo: placeholderImg('Accessories', '064e3b', 'a7f3d0'),
    parentKey: null,
    translations: [
      {
        languageId: 'vi',
        name: 'Phụ kiện',
        description: 'Ốp lưng, đồng hồ thông minh và phụ kiện đi kèm.',
      },
      {
        languageId: 'en',
        name: 'Accessories',
        description: 'Phone cases, smartwatches, and daily add-ons.',
      },
    ],
  },
  // Child categories (level 2)
  {
    key: 'smartphones',
    name: 'Smartphones',
    logo: placeholderImg('Smartphones', '1e3a8a', 'bfdbfe'),
    parentKey: 'electronics',
    translations: [
      {
        languageId: 'vi',
        name: 'Điện thoại thông minh',
        description: 'Các dòng điện thoại flagship và tầm trung mới nhất.',
      },
      {
        languageId: 'en',
        name: 'Smartphones',
        description: 'Flagship and everyday mobile phones.',
      },
    ],
  },
  {
    key: 'laptops',
    name: 'Laptops',
    logo: placeholderImg('Laptops', '1e293b', 'cbd5e1'),
    parentKey: 'electronics',
    translations: [
      {
        languageId: 'vi',
        name: 'Máy tính xách tay',
        description: 'Laptop mỏng nhẹ cho công việc và sáng tạo nội dung.',
      },
      {
        languageId: 'en',
        name: 'Laptops',
        description: 'Ultraportable laptops for work and creators.',
      },
    ],
  },
  {
    key: 'audio',
    name: 'Audio',
    logo: placeholderImg('Audio', '312e81', 'c7d2fe'),
    parentKey: 'electronics',
    translations: [
      {
        languageId: 'vi',
        name: 'Âm thanh',
        description: 'Tai nghe chụp tai, tai nghe không dây và loa di động.',
      },
      {
        languageId: 'en',
        name: 'Audio',
        description: 'Headphones, wireless earbuds, and portable speakers.',
      },
    ],
  },
  {
    key: 'tshirts',
    name: 'T-Shirts',
    logo: placeholderImg('T-Shirts', '7c2d12', 'fed7aa'),
    parentKey: 'fashion',
    translations: [
      {
        languageId: 'vi',
        name: 'Áo thun',
        description: 'Áo thun cotton cơ bản và áo nỉ mặc hằng ngày.',
      },
      {
        languageId: 'en',
        name: 'T-Shirts',
        description: 'Essential cotton tees and casual tops.',
      },
    ],
  },
  {
    key: 'sneakers',
    name: 'Sneakers',
    logo: placeholderImg('Sneakers', '7f1d1d', 'fecaca'),
    parentKey: 'fashion',
    translations: [
      {
        languageId: 'vi',
        name: 'Giày thể thao',
        description: 'Giày sneaker cổ điển và giày chạy bộ.',
      },
      {
        languageId: 'en',
        name: 'Sneakers',
        description: 'Classic sneakers and running footwear.',
      },
    ],
  },
  {
    key: 'backpacks',
    name: 'Backpacks',
    logo: placeholderImg('Backpacks', '365314', 'd9f99d'),
    parentKey: 'fashion',
    translations: [
      {
        languageId: 'vi',
        name: 'Balo',
        description: 'Balo laptop và balo đi học, đi làm gọn nhẹ.',
      },
      {
        languageId: 'en',
        name: 'Backpacks',
        description: 'Everyday backpacks for commuting and travel.',
      },
    ],
  },
  {
    key: 'phone-cases',
    name: 'Phone Cases',
    logo: placeholderImg('Phone+Cases', '134e4a', '99f6e4'),
    parentKey: 'accessories',
    translations: [
      {
        languageId: 'vi',
        name: 'Ốp lưng điện thoại',
        description: 'Ốp lưng chống sốc và ốp lưng từ tính MagSafe.',
      },
      {
        languageId: 'en',
        name: 'Phone Cases',
        description: 'Protective and magnetic smartphone cases.',
      },
    ],
  },
  {
    key: 'smartwatches',
    name: 'Smartwatches',
    logo: placeholderImg('Smartwatches', '164e63', 'a5f3fc'),
    parentKey: 'accessories',
    translations: [
      {
        languageId: 'vi',
        name: 'Đồng hồ thông minh',
        description: 'Đồng hồ theo dõi sức khỏe và tập luyện thể thao.',
      },
      {
        languageId: 'en',
        name: 'Smartwatches',
        description: 'Connected fitness and outdoor smartwatches.',
      },
    ],
  },
]

export const DEV_PRODUCTS: DevProductFixture[] = [
  // --- 10 Published Products (5 seller1, 5 seller2) ---
  {
    key: 'iphone-16-pro',
    name: 'iPhone 16 Pro',
    sellerKey: 'seller1',
    brandKey: 'apple',
    categoryKeys: ['smartphones'],
    publish: { mode: 'published', offsetDays: 1 },
    basePrice: 28990000,
    virtualPrice: 31990000,
    images: [placeholderImg('iPhone+16+Pro+1'), placeholderImg('iPhone+16+Pro+2')],
    variants: [
      { value: 'Color', options: ['Black', 'Titanium'] },
      { value: 'Storage', options: ['256GB', '512GB'] },
    ],
    skus: [
      { value: 'Black-256GB', price: 28990000, stock: 18, image: placeholderImg('iPhone+Black+256') },
      { value: 'Black-512GB', price: 34990000, stock: 6, image: placeholderImg('iPhone+Black+512') },
      { value: 'Titanium-256GB', price: 29490000, stock: 12, image: placeholderImg('iPhone+Ti+256') },
      { value: 'Titanium-512GB', price: 35490000, stock: 0, image: placeholderImg('iPhone+Ti+512') },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'Điện thoại iPhone 16 Pro Chính Hãng',
        description: 'Khung titan bền bỉ, chip A18 Pro mạnh mẽ và hệ thống camera chuyên nghiệp.',
      },
      {
        languageId: 'en',
        name: 'iPhone 16 Pro Official',
        description: 'Grade 5 titanium design, A18 Pro silicon, and pro camera system.',
      },
    ],
  },
  {
    key: 'macbook-air-m3',
    name: 'MacBook Air M3',
    sellerKey: 'seller1',
    brandKey: 'apple',
    categoryKeys: ['laptops'],
    publish: { mode: 'published', offsetDays: 2 },
    basePrice: 27490000,
    virtualPrice: 29990000,
    images: [placeholderImg('MacBook+Air+M3')],
    variants: [{ value: 'RAM', options: ['16GB', '24GB'] }],
    skus: [
      { value: '16GB', price: 27490000, stock: 14, image: placeholderImg('MacBook+16GB') },
      { value: '24GB', price: 32490000, stock: 5, image: placeholderImg('MacBook+24GB') },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'Laptop MacBook Air M3 13 inch',
        description: 'Thiết kế siêu mỏng không quạt, thời lượng pin đến 18 giờ cho công việc di động.',
      },
      {
        languageId: 'en',
        name: 'MacBook Air M3 13 inch',
        description: 'Fanless ultraportable laptop with up to 18 hours of battery life.',
      },
    ],
  },
  {
    key: 'galaxy-s25-ultra',
    name: 'Galaxy S25 Ultra',
    sellerKey: 'seller1',
    brandKey: 'samsung',
    categoryKeys: ['smartphones'],
    publish: { mode: 'published', offsetDays: 3 },
    basePrice: 29990000,
    virtualPrice: 33990000,
    images: [placeholderImg('Galaxy+S25+Ultra')],
    variants: [{ value: 'Storage', options: ['256GB', '512GB'] }],
    skus: [
      { value: '256GB', price: 29990000, stock: 10, image: placeholderImg('S25+256GB') },
      { value: '512GB', price: 33990000, stock: 7, image: placeholderImg('S25+512GB') },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'Điện thoại Samsung Galaxy S25 Ultra',
        description: 'Màn hình Dynamic AMOLED 2X, bút S Pen tích hợp và zoom quang học 5x.',
      },
      {
        languageId: 'en',
        name: 'Samsung Galaxy S25 Ultra',
        description: 'Dynamic AMOLED 2X display with built-in S Pen and 5x optical zoom.',
      },
    ],
  },
  {
    key: 'sony-wh1000xm5',
    name: 'Sony WH-1000XM5',
    sellerKey: 'seller1',
    brandKey: 'sony',
    categoryKeys: ['audio'],
    publish: { mode: 'published', offsetDays: 4 },
    basePrice: 7490000,
    virtualPrice: 8490000,
    images: [placeholderImg('Sony+WH1000XM5')],
    variants: [{ value: 'Color', options: ['Black', 'Silver'] }],
    skus: [
      { value: 'Black', price: 7490000, stock: 22, image: placeholderImg('XM5+Black') },
      { value: 'Silver', price: 7490000, stock: 9, image: placeholderImg('XM5+Silver') },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'Tai nghe chống ồn Sony WH-1000XM5',
        description: 'Chống ồn chủ động đa micro hàng đầu, kết nối đa điểm và pin 30 giờ.',
      },
      {
        languageId: 'en',
        name: 'Sony WH-1000XM5 Wireless Headphones',
        description: 'Industry-leading active noise cancellation with 30-hour battery life.',
      },
    ],
  },
  {
    key: 'apple-magsafe-case',
    name: 'Apple MagSafe Clear Case',
    sellerKey: 'seller1',
    brandKey: 'apple',
    categoryKeys: ['phone-cases', 'smartphones'],
    publish: { mode: 'published', offsetDays: 5 },
    basePrice: 1190000,
    virtualPrice: 1190000,
    images: [placeholderImg('MagSafe+Clear+Case')],
    variants: [],
    skus: [{ value: '', price: 1190000, stock: 40, image: placeholderImg('MagSafe+SKU') }],
    translations: [
      {
        languageId: 'vi',
        name: 'Ốp lưng trong suốt Apple MagSafe',
        description: 'Chất liệu polycarbonate chống ố vàng, tương thích sạc không dây MagSafe.',
      },
      {
        languageId: 'en',
        name: 'Apple MagSafe Clear Case',
        description: 'Scratch-resistant clear case with built-in MagSafe alignment magnets.',
      },
    ],
  },
  {
    key: 'nike-air-force-1',
    name: 'Nike Air Force 1 Classic',
    sellerKey: 'seller2',
    brandKey: 'nike',
    categoryKeys: ['sneakers'],
    publish: { mode: 'published', offsetDays: 6 },
    basePrice: 2690000,
    virtualPrice: 2990000,
    images: [placeholderImg('Nike+AF1+1'), placeholderImg('Nike+AF1+2')],
    variants: [
      { value: 'Color', options: ['White', 'Black'] },
      { value: 'Size', options: ['40', '42'] },
    ],
    skus: [
      { value: 'White-40', price: 2690000, stock: 15, image: placeholderImg('AF1+White+40') },
      { value: 'White-42', price: 2690000, stock: 11, image: placeholderImg('AF1+White+42') },
      { value: 'Black-40', price: 2790000, stock: 8, image: placeholderImg('AF1+Black+40') },
      { value: 'Black-42', price: 2790000, stock: 0, image: placeholderImg('AF1+Black+42') },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'Giày Thể Thao Nike Air Force 1 Cổ Điển',
        description: 'Form giày biểu tượng, đế đệm Air êm ái phù hợp đi hằng ngày.',
      },
      {
        languageId: 'en',
        name: 'Nike Air Force 1 Classic Sneakers',
        description: 'Iconic leather silhouette with cushioned Nike Air midsole.',
      },
    ],
  },
  {
    key: 'uniqlo-supima-tee',
    name: 'Uniqlo Supima Cotton Tee',
    sellerKey: 'seller2',
    brandKey: 'uniqlo',
    categoryKeys: ['tshirts'],
    publish: { mode: 'published', offsetDays: 7 },
    basePrice: 290000,
    virtualPrice: 390000,
    images: [placeholderImg('Uniqlo+Supima+Tee')],
    variants: [
      { value: 'Color', options: ['White', 'Navy'] },
      { value: 'Size', options: ['M', 'L'] },
    ],
    skus: [
      { value: 'White-M', price: 290000, stock: 30, image: placeholderImg('Supima+White+M') },
      { value: 'White-L', price: 290000, stock: 25, image: placeholderImg('Supima+White+L') },
      { value: 'Navy-M', price: 310000, stock: 20, image: placeholderImg('Supima+Navy+M') },
      { value: 'Navy-L', price: 310000, stock: 18, image: placeholderImg('Supima+Navy+L') },
    ],
    // Intentionally EN-only to test missing VI translation filtering
    translations: [
      {
        languageId: 'en',
        name: 'Uniqlo Supima Cotton Crew Neck Tee',
        description: '100% extra-long staple Supima cotton for a soft, smooth finish.',
      },
    ],
  },
  {
    key: 'nike-heritage-backpack',
    name: 'Nike Heritage Backpack',
    sellerKey: 'seller2',
    brandKey: 'nike',
    categoryKeys: ['backpacks', 'accessories'],
    publish: { mode: 'published', offsetDays: 8 },
    basePrice: 890000,
    virtualPrice: 1090000,
    images: [placeholderImg('Nike+Backpack')],
    variants: [{ value: 'Color', options: ['Black', 'Olive'] }],
    skus: [
      { value: 'Black', price: 890000, stock: 16, image: placeholderImg('Backpack+Black') },
      { value: 'Olive', price: 920000, stock: 12, image: placeholderImg('Backpack+Olive') },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'Balo Nike Heritage 25L',
        description: 'Ngăn chống sốc laptop 15 inch, vải polyester dày dặn chống thấm nhẹ.',
      },
      {
        languageId: 'en',
        name: 'Nike Heritage 25L Backpack',
        description: 'Spacious daily backpack with padded 15-inch laptop sleeve.',
      },
    ],
  },
  {
    key: 'uniqlo-dry-tee',
    name: 'Uniqlo Dry Crew Neck Tee',
    sellerKey: 'seller2',
    brandKey: 'uniqlo',
    categoryKeys: ['tshirts'],
    publish: { mode: 'published', offsetDays: 9 },
    basePrice: 149000,
    virtualPrice: 199000,
    images: [placeholderImg('Uniqlo+Dry+Tee')],
    variants: [],
    skus: [{ value: '', price: 149000, stock: 65, image: placeholderImg('Dry+Tee+SKU') }],
    translations: [
      {
        languageId: 'vi',
        name: 'Áo Thun Cổ Tròn Uniqlo Dry Nhanh Khô',
        description: 'Vải thoáng khí thấm hút mồ hôi tốt, phù hợp thời tiết nóng ẩm.',
      },
      {
        languageId: 'en',
        name: 'Uniqlo Dry Crew Neck T-Shirt',
        description: 'Quick-drying breathable crew neck t-shirt for daily wear.',
      },
    ],
  },
  {
    key: 'galaxy-watch-7-sport',
    name: 'Galaxy Watch 7 Sport',
    sellerKey: 'seller2',
    brandKey: 'samsung',
    categoryKeys: ['smartwatches', 'accessories'],
    publish: { mode: 'published', offsetDays: 10 },
    basePrice: 6490000,
    virtualPrice: 7290000,
    images: [placeholderImg('Galaxy+Watch+7')],
    variants: [{ value: 'Band', options: ['Sport', 'Leather'] }],
    skus: [
      { value: 'Sport', price: 6490000, stock: 14, image: placeholderImg('Watch7+Sport') },
      { value: 'Leather', price: 6990000, stock: 6, image: placeholderImg('Watch7+Leather') },
    ],
    // Intentionally EN-only to test missing VI translation filtering
    translations: [
      {
        languageId: 'en',
        name: 'Samsung Galaxy Watch 7 Sport Edition',
        description: 'Dual-frequency GPS, BioActive sensor, and sleek lightweight casing.',
      },
    ],
  },

  // --- 2 Draft Products (1 seller1, 1 seller2) ---
  {
    key: 'sony-wf1000xm6-draft',
    name: 'Sony WF-1000XM6 Draft',
    sellerKey: 'seller1',
    brandKey: 'sony',
    categoryKeys: ['audio'],
    publish: { mode: 'draft' },
    basePrice: 6990000,
    virtualPrice: 7490000,
    images: [placeholderImg('Sony+XM6+Draft')],
    variants: [],
    skus: [{ value: '', price: 6990000, stock: 10, image: placeholderImg('XM6+Draft+SKU') }],
    translations: [
      {
        languageId: 'vi',
        name: 'Tai nghe Sony WF-1000XM6 Bản Nháp',
        description: 'Sản phẩm đang ở trạng thái nháp để kiểm thử khu vực quản trị.',
      },
      {
        languageId: 'en',
        name: 'Sony WF-1000XM6 Draft Earbuds',
        description: 'Unpublished draft item for manage-product filtering and ownership tests.',
      },
    ],
  },
  {
    key: 'nike-running-cap-draft',
    name: 'Nike Running Cap Draft',
    sellerKey: 'seller2',
    brandKey: 'nike',
    categoryKeys: ['accessories'],
    publish: { mode: 'draft' },
    basePrice: 450000,
    virtualPrice: 550000,
    images: [placeholderImg('Nike+Cap+Draft')],
    variants: [{ value: 'Color', options: ['Black', 'White'] }],
    skus: [
      { value: 'Black', price: 450000, stock: 20, image: placeholderImg('Cap+Black') },
      { value: 'White', price: 450000, stock: 15, image: placeholderImg('Cap+White') },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'Mũ Chạy Bộ Nike Bản Nháp',
        description: 'Sản phẩm nháp của Shop 2 dùng để kiểm thử phân quyền chống IDOR.',
      },
      {
        languageId: 'en',
        name: 'Nike Lightweight Running Cap Draft',
        description: 'Shop 2 draft listing for cross-shop ownership isolation tests.',
      },
    ],
  },

  // --- 2 Scheduled Future Products (1 seller1, 1 seller2) ---
  {
    key: 'apple-watch-ultra-3-launch',
    name: 'Apple Watch Ultra 3 Launch',
    sellerKey: 'seller1',
    brandKey: 'apple',
    categoryKeys: ['smartwatches'],
    publish: { mode: 'scheduled', offsetDays: 7 },
    basePrice: 21990000,
    virtualPrice: 23990000,
    images: [placeholderImg('Watch+Ultra+3')],
    variants: [{ value: 'Size', options: ['44mm', '49mm'] }],
    skus: [
      { value: '44mm', price: 21990000, stock: 8, image: placeholderImg('Ultra3+44mm') },
      { value: '49mm', price: 23490000, stock: 5, image: placeholderImg('Ultra3+49mm') },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'Đồng hồ Apple Watch Ultra 3 Hẹn Giờ Mở Bán',
        description: 'Sản phẩm hẹn giờ mở bán trong tương lai (isPublic=false trên quản trị).',
      },
      {
        languageId: 'en',
        name: 'Apple Watch Ultra 3 Scheduled Launch',
        description: 'Future-scheduled launch item hidden from public storefront until publish time.',
      },
    ],
  },
  {
    key: 'uniqlo-winter-hoodie-preorder',
    name: 'Uniqlo Winter Hoodie Preorder',
    sellerKey: 'seller2',
    brandKey: 'uniqlo',
    categoryKeys: ['tshirts'],
    publish: { mode: 'scheduled', offsetDays: 7 },
    basePrice: 790000,
    virtualPrice: 890000,
    images: [placeholderImg('Uniqlo+Hoodie')],
    variants: [
      { value: 'Color', options: ['Gray', 'Black'] },
      { value: 'Size', options: ['M', 'L'] },
    ],
    skus: [
      { value: 'Gray-M', price: 790000, stock: 12, image: placeholderImg('Hoodie+Gray+M') },
      { value: 'Gray-L', price: 790000, stock: 10, image: placeholderImg('Hoodie+Gray+L') },
      { value: 'Black-M', price: 820000, stock: 14, image: placeholderImg('Hoodie+Black+M') },
      { value: 'Black-L', price: 820000, stock: 9, image: placeholderImg('Hoodie+Black+L') },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'Áo Hoodie Mùa Đông Uniqlo Đặt Trước',
        description: 'Sản phẩm hẹn giờ mở bán của Shop 2 với 2 nhóm biến thể.',
      },
      {
        languageId: 'en',
        name: 'Uniqlo Winter Hoodie Preorder',
        description: 'Shop 2 future-scheduled release with two variant dimensions.',
      },
    ],
  },
]

export const DEV_CATALOG_FIXTURES: DevCatalogFixtures = {
  users: DEV_USERS,
  brands: DEV_BRANDS,
  categories: DEV_CATEGORIES,
  products: DEV_PRODUCTS,
}
