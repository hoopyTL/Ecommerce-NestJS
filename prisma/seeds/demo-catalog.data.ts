import { OrderStatus, PaymentStatus, UserStatus } from '@prisma/client'
import { RoleName } from 'src/shared/constants/role.constant'
import { VariantsType } from 'src/shared/models/shared-product.model'
import { DevEntityTranslationFixture, DevUserTranslationFixture } from './dev-catalog.data'

export const DEMO_SEED_EMAIL_DOMAIN = '@demo.ecommerce.local'
export const DEMO_DEFAULT_PASSWORD = process.env.DEMO_SEED_PASSWORD ?? 'Demo@123456'

export const DEMO_CLIENT_PERMISSION_MODULES = ['CART', 'ORDERS', 'PAYMENT'] as const
export const DEMO_SELLER_PERMISSION_MODULES = ['MANAGE-PRODUCT', 'PRODUCT-TRANSLATIONS', 'MANAGE-ORDERS'] as const

export interface DemoUserFixture {
  key: string
  email: string
  name: string
  phoneNumber: string
  avatarAsset: string
  roleName: (typeof RoleName)[keyof typeof RoleName]
  status: UserStatus
  translations: DevUserTranslationFixture[]
}

export interface DemoBrandFixture {
  key: string
  name: string
  logoAsset: string
  translations: DevEntityTranslationFixture[]
}

export interface DemoCategoryFixture {
  key: string
  name: string
  logoAsset: string
  parentKey: string | null
  translations: DevEntityTranslationFixture[]
}

export interface DemoSKUFixture {
  value: string
  price: number
  stock: number
  imageAsset: string
}

export interface DemoProductFixture {
  key: string
  name: string
  sellerKey: string
  brandKey: string
  categoryKeys: string[]
  publishedOffsetDays: number
  basePrice: number
  virtualPrice: number
  imageAssets: string[]
  variants: VariantsType
  skus: DemoSKUFixture[]
  translations: DevEntityTranslationFixture[]
}

export interface DemoCartItemFixture {
  buyerKey: string
  productKey: string
  skuValue: string
  quantity: number
}

export interface DemoOrderFixture {
  key: string
  buyerKey: string
  sellerKey: string
  status: OrderStatus
  paymentStatus: PaymentStatus
  createdOffsetDays: number
  receiver: {
    name: string
    phone: string
    address: string
  }
  items: Array<{
    productKey: string
    skuValue: string
    quantity: number
  }>
}

export interface DemoCatalogFixtures {
  users: DemoUserFixture[]
  brands: DemoBrandFixture[]
  categories: DemoCategoryFixture[]
  products: DemoProductFixture[]
  cartItems: DemoCartItemFixture[]
  orders: DemoOrderFixture[]
}

export const DEMO_USERS: DemoUserFixture[] = [
  {
    key: 'shop-tech',
    email: `shop.tech${DEMO_SEED_EMAIL_DOMAIN}`,
    name: 'TechVerse Flagship',
    phoneNumber: '0908000101',
    avatarAsset: 'avatars/shop-tech.webp',
    roleName: RoleName.Seller,
    status: UserStatus.ACTIVE,
    translations: [
      {
        languageId: 'vi',
        address: '65 Le Loi, Quan 1, TP. Ho Chi Minh',
        description: 'Gian hang chinh hang chuyen thiet bi Apple, Samsung, Sony va phu kien ban lam viec.',
      },
      {
        languageId: 'en',
        address: '65 Le Loi, District 1, Ho Chi Minh City',
        description: 'Authorized flagship storefront for Apple, Samsung, Sony, and workspace peripherals.',
      },
    ],
  },
  {
    key: 'shop-fashion',
    email: `shop.fashion${DEMO_SEED_EMAIL_DOMAIN}`,
    name: 'Atelier Streetwear',
    phoneNumber: '0908000102',
    avatarAsset: 'avatars/shop-fashion.webp',
    roleName: RoleName.Seller,
    status: UserStatus.ACTIVE,
    translations: [
      {
        languageId: 'vi',
        address: '28 Hai Ba Trung, Quan Hoan Kiem, Ha Noi',
        description: 'Bo suu tap giay the thao, trang phuc toi gian va balo ung dung hang ngay.',
      },
      {
        languageId: 'en',
        address: '28 Hai Ba Trung, Hoan Kiem District, Hanoi',
        description: 'Curated footwear, minimalist apparel, and everyday carry essentials.',
      },
    ],
  },
  {
    key: 'buyer-demo',
    email: `buyer${DEMO_SEED_EMAIL_DOMAIN}`,
    name: 'Linh Tran',
    phoneNumber: '0908000201',
    avatarAsset: 'avatars/buyer-demo.webp',
    roleName: RoleName.Client,
    status: UserStatus.ACTIVE,
    translations: [
      {
        languageId: 'vi',
        address: '102 Nguyen Van Troi, Quan Phu Nhuan, TP. Ho Chi Minh',
        description: 'Tai khoan khach hang mau dung cho showcase gio hang va don hang.',
      },
      {
        languageId: 'en',
        address: '102 Nguyen Van Troi, Phu Nhuan District, Ho Chi Minh City',
        description: 'Showcase buyer account with pre-populated cart items and order history.',
      },
    ],
  },
]

export const DEMO_BRANDS: DemoBrandFixture[] = [
  {
    key: 'apple',
    name: 'Apple',
    logoAsset: 'brands/apple.webp',
    translations: [
      { languageId: 'vi', name: 'Apple', description: 'He sinh thai iPhone, MacBook, iPad va thiet bi deo cao cap.' },
      { languageId: 'en', name: 'Apple', description: 'Flagship smartphones, Mac laptops, iPad, and wearables.' },
    ],
  },
  {
    key: 'samsung',
    name: 'Samsung',
    logoAsset: 'brands/samsung.webp',
    translations: [
      {
        languageId: 'vi',
        name: 'Samsung',
        description: 'Thiet bi di dong Galaxy, dien thoai gap va dong ho thong minh.',
      },
      { languageId: 'en', name: 'Samsung', description: 'Galaxy smartphones, foldables, tablets, and smartwatches.' },
    ],
  },
  {
    key: 'sony',
    name: 'Sony',
    logoAsset: 'brands/sony.webp',
    translations: [
      {
        languageId: 'vi',
        name: 'Sony',
        description: 'Tai nghe chong on chu dong va thiet bi am thanh do phan giai cao.',
      },
      { languageId: 'en', name: 'Sony', description: 'Active noise-canceling headphones and high-resolution audio.' },
    ],
  },
  {
    key: 'logitech',
    name: 'Logitech',
    logoAsset: 'brands/logitech.webp',
    translations: [
      { languageId: 'vi', name: 'Logitech', description: 'Chuot va ban phim khong day dong MX cho dan chuyen nghiep.' },
      { languageId: 'en', name: 'Logitech', description: 'MX wireless mice and keyboards crafted for productivity.' },
    ],
  },
  {
    key: 'nike',
    name: 'Nike',
    logoAsset: 'brands/nike.webp',
    translations: [
      { languageId: 'vi', name: 'Nike', description: 'Giay the thao, giay chay bo va balo chinh hang.' },
      { languageId: 'en', name: 'Nike', description: 'Performance running footwear, classic sneakers, and carry.' },
    ],
  },
  {
    key: 'uniqlo',
    name: 'Uniqlo',
    logoAsset: 'brands/uniqlo.webp',
    translations: [
      { languageId: 'vi', name: 'Uniqlo', description: 'Trang phuc LifeWear toi gian tu Nhat Ban.' },
      { languageId: 'en', name: 'Uniqlo', description: 'Minimalist Japanese LifeWear apparel for daily comfort.' },
    ],
  },
  {
    key: 'adidas',
    name: 'Adidas',
    logoAsset: 'brands/adidas.webp',
    translations: [
      { languageId: 'vi', name: 'Adidas', description: 'Dong giay Originals bieu tuong va cong nghe dem BOOST.' },
      { languageId: 'en', name: 'Adidas', description: 'Iconic Originals silhouettes and BOOST running footwear.' },
    ],
  },
]

export const DEMO_CATEGORIES: DemoCategoryFixture[] = [
  // Roots (4)
  {
    key: 'electronics',
    name: 'Electronics',
    logoAsset: 'categories/electronics.webp',
    parentKey: null,
    translations: [
      {
        languageId: 'vi',
        name: 'Thiet bi dien tu',
        description: 'Dien thoai, may tinh xach tay, may tinh bang va am thanh.',
      },
      { languageId: 'en', name: 'Electronics', description: 'Smartphones, laptops, tablets, and personal audio.' },
    ],
  },
  {
    key: 'fashion',
    name: 'Fashion',
    logoAsset: 'categories/fashion.webp',
    parentKey: null,
    translations: [
      { languageId: 'vi', name: 'Thoi trang', description: 'Ao thun, ao khoac va giay the thao chinh hang.' },
      { languageId: 'en', name: 'Fashion', description: 'Everyday apparel, outerwear, and sneakers.' },
    ],
  },
  {
    key: 'accessories',
    name: 'Accessories',
    logoAsset: 'categories/accessories.webp',
    parentKey: null,
    translations: [
      { languageId: 'vi', name: 'Phu kien', description: 'Dong ho thong minh, op lung va balo di chuyen.' },
      { languageId: 'en', name: 'Accessories', description: 'Smartwatches, protective cases, and everyday backpacks.' },
    ],
  },
  {
    key: 'workspace',
    name: 'Workspace',
    logoAsset: 'categories/workspace.webp',
    parentKey: null,
    translations: [
      { languageId: 'vi', name: 'Ban lam viec', description: 'Ban phim, chuot cong thai hoc va phu kien van phong.' },
      { languageId: 'en', name: 'Workspace', description: 'Ergonomic mice, wireless keyboards, and desk accessories.' },
    ],
  },
  // Children (10)
  {
    key: 'smartphones',
    name: 'Smartphones',
    logoAsset: 'categories/smartphones.webp',
    parentKey: 'electronics',
    translations: [
      { languageId: 'vi', name: 'Dien thoai thong minh', description: 'Dien thoai flagship va man hinh gap.' },
      { languageId: 'en', name: 'Smartphones', description: 'Flagship and foldable smartphones.' },
    ],
  },
  {
    key: 'laptops',
    name: 'Laptops',
    logoAsset: 'categories/laptops.webp',
    parentKey: 'electronics',
    translations: [
      { languageId: 'vi', name: 'May tinh xach tay', description: 'Ultrabook mong nhe va may tinh bang.' },
      { languageId: 'en', name: 'Laptops', description: 'Ultraportable laptops and pro tablets.' },
    ],
  },
  {
    key: 'audio',
    name: 'Audio',
    logoAsset: 'categories/audio.webp',
    parentKey: 'electronics',
    translations: [
      { languageId: 'vi', name: 'Am thanh', description: 'Tai nghe ANC, true wireless va loa di dong.' },
      { languageId: 'en', name: 'Audio', description: 'ANC headphones, earbuds, and portable speakers.' },
    ],
  },
  {
    key: 'tshirts',
    name: 'T-Shirts',
    logoAsset: 'categories/tshirts.webp',
    parentKey: 'fashion',
    translations: [
      { languageId: 'vi', name: 'Ao thun', description: 'Ao thun cotton cao cap mac hang ngay.' },
      { languageId: 'en', name: 'T-Shirts', description: 'Supima cotton and breathable daily tees.' },
    ],
  },
  {
    key: 'sneakers',
    name: 'Sneakers',
    logoAsset: 'categories/sneakers.webp',
    parentKey: 'fashion',
    translations: [
      { languageId: 'vi', name: 'Giay the thao', description: 'Giay lifestyle co dien va giay chay bo.' },
      { languageId: 'en', name: 'Sneakers', description: 'Lifestyle classics and road running shoes.' },
    ],
  },
  {
    key: 'outerwear',
    name: 'Outerwear',
    logoAsset: 'categories/outerwear.webp',
    parentKey: 'fashion',
    translations: [
      { languageId: 'vi', name: 'Ao khoac', description: 'Ao khoac chong nang va hoodie nhe.' },
      { languageId: 'en', name: 'Outerwear', description: 'Breathable zip hoodies and lightweight layers.' },
    ],
  },
  {
    key: 'backpacks',
    name: 'Backpacks',
    logoAsset: 'categories/backpacks.webp',
    parentKey: 'accessories',
    translations: [
      { languageId: 'vi', name: 'Balo', description: 'Balo dung laptop va di lam hang ngay.' },
      { languageId: 'en', name: 'Backpacks', description: 'Laptop-ready commute and travel backpacks.' },
    ],
  },
  {
    key: 'smartwatches',
    name: 'Smartwatches',
    logoAsset: 'categories/smartwatches.webp',
    parentKey: 'accessories',
    translations: [
      { languageId: 'vi', name: 'Dong ho thong minh', description: 'Theo doi suc khoe va tap luyen.' },
      { languageId: 'en', name: 'Smartwatches', description: 'Health tracking and fitness wearables.' },
    ],
  },
  {
    key: 'phone-cases',
    name: 'Phone Cases',
    logoAsset: 'categories/phone-cases.webp',
    parentKey: 'accessories',
    translations: [
      { languageId: 'vi', name: 'Op lung dien thoai', description: 'Op lung MagSafe va bao ve chong soc.' },
      { languageId: 'en', name: 'Phone Cases', description: 'MagSafe silicone and protective cases.' },
    ],
  },
  {
    key: 'peripherals',
    name: 'Peripherals',
    logoAsset: 'categories/peripherals.webp',
    parentKey: 'workspace',
    translations: [
      { languageId: 'vi', name: 'Thiet bi ngoai vi', description: 'Chuot khong day va ban phim da ket noi.' },
      { languageId: 'en', name: 'Peripherals', description: 'Wireless mice and multi-device keyboards.' },
    ],
  },
]

export const DEMO_PRODUCTS: DemoProductFixture[] = [
  {
    key: 'iphone-16-pro',
    name: 'iPhone 16 Pro Titanium',
    sellerKey: 'shop-tech',
    brandKey: 'apple',
    categoryKeys: ['electronics', 'smartphones'],
    publishedOffsetDays: 30,
    basePrice: 28_990_000,
    virtualPrice: 30_990_000,
    imageAssets: ['products/iphone-16-pro.webp'],
    variants: [
      { value: 'Color', options: ['Natural Titanium', 'Black Titanium'] },
      { value: 'Storage', options: ['256GB', '512GB'] },
    ],
    skus: [
      { value: 'Natural Titanium-256GB', price: 28_990_000, stock: 24, imageAsset: 'products/iphone-16-pro.webp' },
      { value: 'Natural Titanium-512GB', price: 34_490_000, stock: 12, imageAsset: 'products/iphone-16-pro.webp' },
      { value: 'Black Titanium-256GB', price: 28_990_000, stock: 18, imageAsset: 'products/iphone-16-pro.webp' },
      { value: 'Black Titanium-512GB', price: 34_490_000, stock: 10, imageAsset: 'products/iphone-16-pro.webp' },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'iPhone 16 Pro Khung Titan Chinh Hang',
        description: 'Chip A18 Pro, camera 48MP Fusion, nut Dieu khien Camera va khung titan cao cap.',
      },
      {
        languageId: 'en',
        name: 'iPhone 16 Pro Titanium Official',
        description: 'A18 Pro chip, 48MP Fusion camera, Camera Control button, and Grade 5 titanium frame.',
      },
    ],
  },
  {
    key: 'iphone-16-plus',
    name: 'iPhone 16 Plus',
    sellerKey: 'shop-tech',
    brandKey: 'apple',
    categoryKeys: ['electronics', 'smartphones'],
    publishedOffsetDays: 29,
    basePrice: 24_990_000,
    virtualPrice: 26_490_000,
    imageAssets: ['products/iphone-16-plus.webp'],
    variants: [
      { value: 'Color', options: ['Ultramarine', 'Black'] },
      { value: 'Storage', options: ['128GB', '256GB'] },
    ],
    skus: [
      { value: 'Ultramarine-128GB', price: 24_990_000, stock: 20, imageAsset: 'products/iphone-16-plus.webp' },
      { value: 'Ultramarine-256GB', price: 27_990_000, stock: 15, imageAsset: 'products/iphone-16-plus.webp' },
      { value: 'Black-128GB', price: 24_990_000, stock: 16, imageAsset: 'products/iphone-16-plus.webp' },
      { value: 'Black-256GB', price: 27_990_000, stock: 12, imageAsset: 'products/iphone-16-plus.webp' },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'iPhone 16 Plus Man Hinh 6.7 inch',
        description: 'Thoi luong pin vuot troi, chip A18 va man hinh Super Retina XDR sac net.',
      },
      {
        languageId: 'en',
        name: 'iPhone 16 Plus 6.7-inch',
        description: 'All-day battery life, A18 chip, and vibrant 6.7-inch Super Retina XDR display.',
      },
    ],
  },
  {
    key: 'macbook-air-m3',
    name: 'MacBook Air 13 M3',
    sellerKey: 'shop-tech',
    brandKey: 'apple',
    categoryKeys: ['electronics', 'laptops'],
    publishedOffsetDays: 28,
    basePrice: 27_490_000,
    virtualPrice: 29_990_000,
    imageAssets: ['products/macbook-air-m3.webp'],
    variants: [{ value: 'Color', options: ['Midnight', 'Starlight', 'Silver'] }],
    skus: [
      { value: 'Midnight', price: 27_490_000, stock: 18, imageAsset: 'products/macbook-air-m3.webp' },
      { value: 'Starlight', price: 27_490_000, stock: 14, imageAsset: 'products/macbook-air-m3.webp' },
      { value: 'Silver', price: 27_490_000, stock: 16, imageAsset: 'products/macbook-air-m3.webp' },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'MacBook Air 13 inch M3 16GB/256GB',
        description: 'Thiet ke khong quat im lang, pin len den 18 gio va hieu nang Apple M3.',
      },
      {
        languageId: 'en',
        name: 'MacBook Air 13-inch M3 16GB/256GB',
        description: 'Silent fanless aluminum design, up to 18 hours battery life, powered by Apple M3.',
      },
    ],
  },
  {
    key: 'macbook-pro-m4',
    name: 'MacBook Pro 14 M4',
    sellerKey: 'shop-tech',
    brandKey: 'apple',
    categoryKeys: ['electronics', 'laptops'],
    publishedOffsetDays: 27,
    basePrice: 39_990_000,
    virtualPrice: 42_990_000,
    imageAssets: ['products/macbook-pro-m4.webp'],
    variants: [{ value: 'Memory', options: ['16GB/512GB', '24GB/1TB'] }],
    skus: [
      { value: '16GB/512GB', price: 39_990_000, stock: 12, imageAsset: 'products/macbook-pro-m4.webp' },
      { value: '24GB/1TB', price: 49_990_000, stock: 8, imageAsset: 'products/macbook-pro-m4.webp' },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'MacBook Pro 14 inch M4 Space Black',
        description: 'Man hinh Liquid Retina XDR 120Hz, 3 cong Thunderbolt 4 va hieu nang do hoa M4.',
      },
      {
        languageId: 'en',
        name: 'MacBook Pro 14-inch M4 Space Black',
        description: '120Hz Liquid Retina XDR display, three Thunderbolt 4 ports, and Apple M4 compute power.',
      },
    ],
  },
  {
    key: 'ipad-air-m2',
    name: 'iPad Air 11 M2',
    sellerKey: 'shop-tech',
    brandKey: 'apple',
    categoryKeys: ['electronics', 'laptops'],
    publishedOffsetDays: 26,
    basePrice: 16_990_000,
    virtualPrice: 18_490_000,
    imageAssets: ['products/ipad-air-m2.webp'],
    variants: [{ value: 'Storage', options: ['128GB WiFi', '256GB WiFi'] }],
    skus: [
      { value: '128GB WiFi', price: 16_990_000, stock: 22, imageAsset: 'products/ipad-air-m2.webp' },
      { value: '256GB WiFi', price: 19_490_000, stock: 14, imageAsset: 'products/ipad-air-m2.webp' },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'iPad Air 11 inch Chip M2',
        description: 'Ho tro Apple Pencil Pro, camera ngang Center Stage va chip M2 muot ma.',
      },
      {
        languageId: 'en',
        name: 'iPad Air 11-inch M2',
        description: 'Supports Apple Pencil Pro, landscape Center Stage camera, and fast M2 performance.',
      },
    ],
  },
  {
    key: 'airpods-pro-2',
    name: 'AirPods Pro 2 USB-C',
    sellerKey: 'shop-tech',
    brandKey: 'apple',
    categoryKeys: ['electronics', 'audio'],
    publishedOffsetDays: 25,
    basePrice: 5_990_000,
    virtualPrice: 6_790_000,
    imageAssets: ['products/airpods-pro-2.webp'],
    variants: [],
    skus: [{ value: '', price: 5_990_000, stock: 45, imageAsset: 'products/airpods-pro-2.webp' }],
    translations: [
      {
        languageId: 'vi',
        name: 'Tai nghe AirPods Pro 2 Cong USB-C',
        description: 'Chip H2 chong on chu dong gap doi, am thanh thich ung va hop sac MagSafe USB-C.',
      },
      {
        languageId: 'en',
        name: 'AirPods Pro 2 with USB-C',
        description: 'H2 chip with Adaptive Audio, active noise cancellation, and MagSafe USB-C charging case.',
      },
    ],
  },
  {
    key: 'apple-watch-s10',
    name: 'Apple Watch Series 10',
    sellerKey: 'shop-tech',
    brandKey: 'apple',
    categoryKeys: ['accessories', 'smartwatches'],
    publishedOffsetDays: 24,
    basePrice: 10_990_000,
    virtualPrice: 11_990_000,
    imageAssets: ['products/apple-watch-s10.webp'],
    variants: [{ value: 'Case Size', options: ['42mm', '46mm'] }],
    skus: [
      { value: '42mm', price: 10_990_000, stock: 20, imageAsset: 'products/apple-watch-s10.webp' },
      { value: '46mm', price: 11_990_000, stock: 16, imageAsset: 'products/apple-watch-s10.webp' },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'Apple Watch Series 10 GPS',
        description: 'Man hinh OLED goc rong mong nhe, sac nhanh 80% trong 30 phut va cam bien suc khoe toan dien.',
      },
      {
        languageId: 'en',
        name: 'Apple Watch Series 10 GPS',
        description: 'Thinner wide-angle OLED display, fast charging, and comprehensive wellness tracking.',
      },
    ],
  },
  {
    key: 'apple-magsafe-case',
    name: 'Apple Silicone MagSafe Case',
    sellerKey: 'shop-tech',
    brandKey: 'apple',
    categoryKeys: ['accessories', 'phone-cases'],
    publishedOffsetDays: 23,
    basePrice: 1_290_000,
    virtualPrice: 1_490_000,
    imageAssets: ['products/apple-magsafe-case.webp'],
    variants: [{ value: 'Color', options: ['Plum', 'Stone Gray', 'Black'] }],
    skus: [
      { value: 'Plum', price: 1_290_000, stock: 40, imageAsset: 'products/apple-magsafe-case.webp' },
      { value: 'Stone Gray', price: 1_290_000, stock: 35, imageAsset: 'products/apple-magsafe-case.webp' },
      { value: 'Black', price: 1_290_000, stock: 50, imageAsset: 'products/apple-magsafe-case.webp' },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'Op lung Silicone MagSafe Chinh Hang Apple',
        description: 'Be mat silicone mem min, lot microfiber chong tray va vong nam cham MagSafe chinh xac.',
      },
      {
        languageId: 'en',
        name: 'Apple Silicone Case with MagSafe',
        description: 'Silky soft-touch silicone exterior, microfiber lining, and aligned MagSafe magnets.',
      },
    ],
  },
  {
    key: 'galaxy-s25-ultra',
    name: 'Samsung Galaxy S25 Ultra',
    sellerKey: 'shop-tech',
    brandKey: 'samsung',
    categoryKeys: ['electronics', 'smartphones'],
    publishedOffsetDays: 22,
    basePrice: 31_990_000,
    virtualPrice: 34_990_000,
    imageAssets: ['products/galaxy-s25-ultra.webp'],
    variants: [
      { value: 'Color', options: ['Titanium Silverblue', 'Titanium Black'] },
      { value: 'Storage', options: ['256GB', '512GB'] },
    ],
    skus: [
      {
        value: 'Titanium Silverblue-256GB',
        price: 31_990_000,
        stock: 18,
        imageAsset: 'products/galaxy-s25-ultra.webp',
      },
      {
        value: 'Titanium Silverblue-512GB',
        price: 35_490_000,
        stock: 10,
        imageAsset: 'products/galaxy-s25-ultra.webp',
      },
      { value: 'Titanium Black-256GB', price: 31_990_000, stock: 15, imageAsset: 'products/galaxy-s25-ultra.webp' },
      { value: 'Titanium Black-512GB', price: 35_490_000, stock: 9, imageAsset: 'products/galaxy-s25-ultra.webp' },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'Samsung Galaxy S25 Ultra 5G',
        description: 'But S Pen tich hop, camera 200MP zoom quang hoc va bo tinh nang Galaxy AI.',
      },
      {
        languageId: 'en',
        name: 'Samsung Galaxy S25 Ultra 5G',
        description: 'Built-in S Pen, 200MP pro camera system, titanium frame, and Galaxy AI tools.',
      },
    ],
  },
  {
    key: 'galaxy-z-flip6',
    name: 'Samsung Galaxy Z Flip6',
    sellerKey: 'shop-tech',
    brandKey: 'samsung',
    categoryKeys: ['electronics', 'smartphones'],
    publishedOffsetDays: 21,
    basePrice: 23_990_000,
    virtualPrice: 26_990_000,
    imageAssets: ['products/galaxy-z-flip6.webp'],
    variants: [{ value: 'Color', options: ['Mint', 'Silver Shadow'] }],
    skus: [
      { value: 'Mint', price: 23_990_000, stock: 14, imageAsset: 'products/galaxy-z-flip6.webp' },
      { value: 'Silver Shadow', price: 23_990_000, stock: 16, imageAsset: 'products/galaxy-z-flip6.webp' },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'Samsung Galaxy Z Flip6 256GB',
        description: 'Thiet ke gap gon thoi trang, man hinh ngoai FlexWindow va camera 50MP sac net.',
      },
      {
        languageId: 'en',
        name: 'Samsung Galaxy Z Flip6 256GB',
        description: 'Pocketable foldable design, interactive FlexWindow cover screen, and 50MP FlexCam.',
      },
    ],
  },
  {
    key: 'galaxy-tab-s10',
    name: 'Samsung Galaxy Tab S10+',
    sellerKey: 'shop-tech',
    brandKey: 'samsung',
    categoryKeys: ['electronics', 'laptops'],
    publishedOffsetDays: 20,
    basePrice: 24_490_000,
    virtualPrice: 26_990_000,
    imageAssets: ['products/galaxy-tab-s10.webp'],
    variants: [{ value: 'Connectivity', options: ['WiFi 256GB', '5G 256GB'] }],
    skus: [
      { value: 'WiFi 256GB', price: 24_490_000, stock: 12, imageAsset: 'products/galaxy-tab-s10.webp' },
      { value: '5G 256GB', price: 27_990_000, stock: 8, imageAsset: 'products/galaxy-tab-s10.webp' },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'May tinh bang Samsung Galaxy Tab S10+',
        description: 'Man hinh Dynamic AMOLED 2X chong choi 12.4 inch, kem but S Pen va khang nuoc IP68.',
      },
      {
        languageId: 'en',
        name: 'Samsung Galaxy Tab S10+ Tablet',
        description: '12.4-inch anti-reflective Dynamic AMOLED 2X display with included S Pen and IP68 rating.',
      },
    ],
  },
  {
    key: 'galaxy-watch-7',
    name: 'Samsung Galaxy Watch 7',
    sellerKey: 'shop-tech',
    brandKey: 'samsung',
    categoryKeys: ['accessories', 'smartwatches'],
    publishedOffsetDays: 19,
    basePrice: 7_490_000,
    virtualPrice: 8_490_000,
    imageAssets: ['products/galaxy-watch-7.webp'],
    variants: [{ value: 'Size', options: ['40mm', '44mm'] }],
    skus: [
      { value: '40mm', price: 7_490_000, stock: 20, imageAsset: 'products/galaxy-watch-7.webp' },
      { value: '44mm', price: 7_990_000, stock: 18, imageAsset: 'products/galaxy-watch-7.webp' },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'Dong ho thong minh Samsung Galaxy Watch 7',
        description: 'Cam bien BioActive the he moi, GPS tan so kep va phan tich giac ngu chuyen sau.',
      },
      {
        languageId: 'en',
        name: 'Samsung Galaxy Watch 7 Smartwatch',
        description: 'Next-gen BioActive sensor, dual-frequency GPS, and sleep wellness insights.',
      },
    ],
  },
  {
    key: 'sony-wh1000xm5',
    name: 'Sony WH-1000XM5 Wireless ANC',
    sellerKey: 'shop-tech',
    brandKey: 'sony',
    categoryKeys: ['electronics', 'audio'],
    publishedOffsetDays: 18,
    basePrice: 7_990_000,
    virtualPrice: 8_990_000,
    imageAssets: ['products/sony-wh1000xm5.webp'],
    variants: [{ value: 'Color', options: ['Black', 'Platinum Silver'] }],
    skus: [
      { value: 'Black', price: 7_990_000, stock: 26, imageAsset: 'products/sony-wh1000xm5.webp' },
      { value: 'Platinum Silver', price: 7_990_000, stock: 20, imageAsset: 'products/sony-wh1000xm5.webp' },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'Tai nghe chup tai chong on Sony WH-1000XM5',
        description: '8 micro chong on hang dau, ket noi da diem va thoi luong pin den 30 gio.',
      },
      {
        languageId: 'en',
        name: 'Sony WH-1000XM5 Noise Canceling Headphones',
        description: 'Eight-microphone industry-leading ANC, multipoint Bluetooth, and 30-hour battery life.',
      },
    ],
  },
  {
    key: 'sony-wf1000xm5',
    name: 'Sony WF-1000XM5 Earbuds',
    sellerKey: 'shop-tech',
    brandKey: 'sony',
    categoryKeys: ['electronics', 'audio'],
    publishedOffsetDays: 17,
    basePrice: 6_290_000,
    virtualPrice: 6_990_000,
    imageAssets: ['products/sony-wf1000xm5.webp'],
    variants: [{ value: 'Color', options: ['Black', 'Smoky Pink'] }],
    skus: [
      { value: 'Black', price: 6_290_000, stock: 24, imageAsset: 'products/sony-wf1000xm5.webp' },
      { value: 'Smoky Pink', price: 6_290_000, stock: 16, imageAsset: 'products/sony-wf1000xm5.webp' },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'Tai nghe True Wireless Sony WF-1000XM5',
        description: 'Thiet ke nho gon em ai, ho tro LDAC Hi-Res Audio va chong on chu dong vuot troi.',
      },
      {
        languageId: 'en',
        name: 'Sony WF-1000XM5 True Wireless Earbuds',
        description: 'Compact ergonomic fit, Hi-Res Audio via LDAC, and best-in-class noise cancellation.',
      },
    ],
  },
  {
    key: 'sony-linkbuds-speaker',
    name: 'Sony LinkBuds Portable Speaker',
    sellerKey: 'shop-tech',
    brandKey: 'sony',
    categoryKeys: ['electronics', 'audio'],
    publishedOffsetDays: 16,
    basePrice: 3_990_000,
    virtualPrice: 4_490_000,
    imageAssets: ['products/sony-linkbuds-speaker.webp'],
    variants: [{ value: 'Color', options: ['Light Gray', 'Black'] }],
    skus: [
      { value: 'Light Gray', price: 3_990_000, stock: 22, imageAsset: 'products/sony-linkbuds-speaker.webp' },
      { value: 'Black', price: 3_990_000, stock: 20, imageAsset: 'products/sony-linkbuds-speaker.webp' },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'Loa Bluetooth di dong Sony LinkBuds Speaker',
        description: 'Mang loa X-Balanced trong treo, de sac tien loi va chong tia nuoc IPX4.',
      },
      {
        languageId: 'en',
        name: 'Sony LinkBuds Portable Wireless Speaker',
        description: 'Balanced X-Balanced speaker unit, charging cradle included, and IPX4 splash resistance.',
      },
    ],
  },
  {
    key: 'logitech-mx-master-3s',
    name: 'Logitech MX Master 3S',
    sellerKey: 'shop-tech',
    brandKey: 'logitech',
    categoryKeys: ['workspace', 'peripherals'],
    publishedOffsetDays: 15,
    basePrice: 2_390_000,
    virtualPrice: 2_690_000,
    imageAssets: ['products/logitech-mx-master-3s.webp'],
    variants: [{ value: 'Color', options: ['Graphite', 'Pale Gray'] }],
    skus: [
      { value: 'Graphite', price: 2_390_000, stock: 40, imageAsset: 'products/logitech-mx-master-3s.webp' },
      { value: 'Pale Gray', price: 2_390_000, stock: 32, imageAsset: 'products/logitech-mx-master-3s.webp' },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'Chuot khong day Logitech MX Master 3S',
        description: 'Cam bien 8.000 DPI tren kinh, cuon dien tu MagSpeed va nut bam yen tinh.',
      },
      {
        languageId: 'en',
        name: 'Logitech MX Master 3S Wireless Mouse',
        description: '8,000 DPI track-on-glass sensor, MagSpeed electromagnetic wheel, and Quiet Clicks.',
      },
    ],
  },
  {
    key: 'logitech-mx-keys-s',
    name: 'Logitech MX Keys S Wireless',
    sellerKey: 'shop-tech',
    brandKey: 'logitech',
    categoryKeys: ['workspace', 'peripherals'],
    publishedOffsetDays: 14,
    basePrice: 2_690_000,
    virtualPrice: 2_990_000,
    imageAssets: ['products/logitech-mx-keys-s.webp'],
    variants: [{ value: 'Color', options: ['Graphite', 'Pale Gray'] }],
    skus: [
      { value: 'Graphite', price: 2_690_000, stock: 30, imageAsset: 'products/logitech-mx-keys-s.webp' },
      { value: 'Pale Gray', price: 2_690_000, stock: 24, imageAsset: 'products/logitech-mx-keys-s.webp' },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'Ban phim khong day Logitech MX Keys S',
        description: 'Phim lom om ngon tay, den nen thong minh tu bat va chuyen nhanh 3 thiet bi.',
      },
      {
        languageId: 'en',
        name: 'Logitech MX Keys S Wireless Keyboard',
        description: 'Spherical dished keys, smart proximity backlighting, and Easy-Switch across 3 devices.',
      },
    ],
  },
  {
    key: 'nike-air-force-1',
    name: "Nike Air Force 1 '07",
    sellerKey: 'shop-fashion',
    brandKey: 'nike',
    categoryKeys: ['fashion', 'sneakers'],
    publishedOffsetDays: 13,
    basePrice: 2_929_000,
    virtualPrice: 3_290_000,
    imageAssets: ['products/nike-air-force-1.webp'],
    variants: [
      { value: 'Color', options: ['Triple White', 'Triple Black'] },
      { value: 'Size', options: ['40', '41', '42'] },
    ],
    skus: [
      { value: 'Triple White-40', price: 2_929_000, stock: 22, imageAsset: 'products/nike-air-force-1.webp' },
      { value: 'Triple White-41', price: 2_929_000, stock: 25, imageAsset: 'products/nike-air-force-1.webp' },
      { value: 'Triple White-42', price: 2_929_000, stock: 18, imageAsset: 'products/nike-air-force-1.webp' },
      { value: 'Triple Black-40', price: 2_929_000, stock: 15, imageAsset: 'products/nike-air-force-1.webp' },
      { value: 'Triple Black-41', price: 2_929_000, stock: 18, imageAsset: 'products/nike-air-force-1.webp' },
      { value: 'Triple Black-42', price: 2_929_000, stock: 14, imageAsset: 'products/nike-air-force-1.webp' },
    ],
    translations: [
      {
        languageId: 'vi',
        name: "Giay Sneaker Nike Air Force 1 '07",
        description: 'Da hat cao cap, bo dem Nike Air em ai va kieu dang bieu tuong de phoi do.',
      },
      {
        languageId: 'en',
        name: "Nike Air Force 1 '07 Sneakers",
        description: 'Crisp stitched leather overlays, Nike Air cushioning, and timeless low-top silhouette.',
      },
    ],
  },
  {
    key: 'nike-pegasus-41',
    name: 'Nike Air Zoom Pegasus 41',
    sellerKey: 'shop-fashion',
    brandKey: 'nike',
    categoryKeys: ['fashion', 'sneakers'],
    publishedOffsetDays: 12,
    basePrice: 3_669_000,
    virtualPrice: 3_990_000,
    imageAssets: ['products/nike-pegasus-41.webp'],
    variants: [{ value: 'Size', options: ['40', '41', '42', '43'] }],
    skus: [
      { value: '40', price: 3_669_000, stock: 16, imageAsset: 'products/nike-pegasus-41.webp' },
      { value: '41', price: 3_669_000, stock: 20, imageAsset: 'products/nike-pegasus-41.webp' },
      { value: '42', price: 3_669_000, stock: 22, imageAsset: 'products/nike-pegasus-41.webp' },
      { value: '43', price: 3_669_000, stock: 14, imageAsset: 'products/nike-pegasus-41.webp' },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'Giay chay bo Nike Air Zoom Pegasus 41',
        description: 'Bo dem ReactX dan hoi cao ket hop hai tui khi Air Zoom va than luoi thoang khi.',
      },
      {
        languageId: 'en',
        name: 'Nike Air Zoom Pegasus 41 Running Shoes',
        description: 'Responsive ReactX foam midsole paired with dual Air Zoom units and breathable mesh.',
      },
    ],
  },
  {
    key: 'nike-heritage-backpack',
    name: 'Nike Heritage 25L Backpack',
    sellerKey: 'shop-fashion',
    brandKey: 'nike',
    categoryKeys: ['accessories', 'backpacks'],
    publishedOffsetDays: 11,
    basePrice: 950_000,
    virtualPrice: 1_150_000,
    imageAssets: ['products/nike-heritage-backpack.webp'],
    variants: [{ value: 'Color', options: ['Black', 'Olive'] }],
    skus: [
      { value: 'Black', price: 950_000, stock: 35, imageAsset: 'products/nike-heritage-backpack.webp' },
      { value: 'Olive', price: 950_000, stock: 25, imageAsset: 'products/nike-heritage-backpack.webp' },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'Balo Nike Heritage 25L Ngan Laptop 15 inch',
        description: 'Vai polyester det day ben bi, ngan chong soc laptop 15 inch va quai deo em ai.',
      },
      {
        languageId: 'en',
        name: 'Nike Heritage 25L Everyday Backpack',
        description: 'Densely woven polyester shell, internal 15-inch laptop sleeve, and padded straps.',
      },
    ],
  },
  {
    key: 'adidas-ultraboost-5',
    name: 'Adidas Ultraboost 5',
    sellerKey: 'shop-fashion',
    brandKey: 'adidas',
    categoryKeys: ['fashion', 'sneakers'],
    publishedOffsetDays: 10,
    basePrice: 4_500_000,
    virtualPrice: 4_900_000,
    imageAssets: ['products/adidas-ultraboost-5.webp'],
    variants: [{ value: 'Size', options: ['40', '41', '42'] }],
    skus: [
      { value: '40', price: 4_500_000, stock: 18, imageAsset: 'products/adidas-ultraboost-5.webp' },
      { value: '41', price: 4_500_000, stock: 20, imageAsset: 'products/adidas-ultraboost-5.webp' },
      { value: '42', price: 4_500_000, stock: 16, imageAsset: 'products/adidas-ultraboost-5.webp' },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'Giay chay bo Adidas Ultraboost 5',
        description: 'De giua Light BOOST sieu nhe, than Primeknit om chan va de ngoai cao su Continental.',
      },
      {
        languageId: 'en',
        name: 'Adidas Ultraboost 5 Running Shoes',
        description: 'Light BOOST energy return midsole, adaptive Primeknit upper, and Continental rubber outsole.',
      },
    ],
  },
  {
    key: 'adidas-samba-og',
    name: 'Adidas Samba OG',
    sellerKey: 'shop-fashion',
    brandKey: 'adidas',
    categoryKeys: ['fashion', 'sneakers'],
    publishedOffsetDays: 9,
    basePrice: 2_700_000,
    virtualPrice: 2_950_000,
    imageAssets: ['products/adidas-samba-og.webp'],
    variants: [
      { value: 'Color', options: ['Cloud White', 'Core Black'] },
      { value: 'Size', options: ['39', '41'] },
    ],
    skus: [
      { value: 'Cloud White-39', price: 2_700_000, stock: 16, imageAsset: 'products/adidas-samba-og.webp' },
      { value: 'Cloud White-41', price: 2_700_000, stock: 20, imageAsset: 'products/adidas-samba-og.webp' },
      { value: 'Core Black-39', price: 2_700_000, stock: 14, imageAsset: 'products/adidas-samba-og.webp' },
      { value: 'Core Black-41', price: 2_700_000, stock: 18, imageAsset: 'products/adidas-samba-og.webp' },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'Giay Adidas Originals Samba OG',
        description: 'Da mem phoi mui da lon chu T co dien va de gum bam san dac trung.',
      },
      {
        languageId: 'en',
        name: 'Adidas Originals Samba OG',
        description: 'Full-grain leather upper with suede T-toe overlay and signature gum rubber outsole.',
      },
    ],
  },
  {
    key: 'uniqlo-supima-tee',
    name: 'Uniqlo Supima Cotton Crew Tee',
    sellerKey: 'shop-fashion',
    brandKey: 'uniqlo',
    categoryKeys: ['fashion', 'tshirts'],
    publishedOffsetDays: 8,
    basePrice: 391_000,
    virtualPrice: 489_000,
    imageAssets: ['products/uniqlo-supima-tee.webp'],
    variants: [
      { value: 'Color', options: ['White', 'Navy'] },
      { value: 'Size', options: ['M', 'L'] },
    ],
    skus: [
      { value: 'White-M', price: 391_000, stock: 60, imageAsset: 'products/uniqlo-supima-tee.webp' },
      { value: 'White-L', price: 391_000, stock: 55, imageAsset: 'products/uniqlo-supima-tee.webp' },
      { value: 'Navy-M', price: 391_000, stock: 50, imageAsset: 'products/uniqlo-supima-tee.webp' },
      { value: 'Navy-L', price: 391_000, stock: 45, imageAsset: 'products/uniqlo-supima-tee.webp' },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'Ao thun co tron Uniqlo 100% Cotton Supima',
        description: 'Soi bong Supima dai muot, it xu long va phom dang toi gian mac quanh nam.',
      },
      {
        languageId: 'en',
        name: 'Uniqlo 100% Supima Cotton Crew Neck T-Shirt',
        description: 'Smooth extra-long staple Supima cotton with clean tailored fit for everyday wear.',
      },
    ],
  },
  {
    key: 'uniqlo-airism-hoodie',
    name: 'Uniqlo AIRism UV Mesh Hoodie',
    sellerKey: 'shop-fashion',
    brandKey: 'uniqlo',
    categoryKeys: ['fashion', 'outerwear'],
    publishedOffsetDays: 7,
    basePrice: 686_000,
    virtualPrice: 784_000,
    imageAssets: ['products/uniqlo-airism-hoodie.webp'],
    variants: [{ value: 'Size', options: ['M', 'L', 'XL'] }],
    skus: [
      { value: 'M', price: 686_000, stock: 40, imageAsset: 'products/uniqlo-airism-hoodie.webp' },
      { value: 'L', price: 686_000, stock: 38, imageAsset: 'products/uniqlo-airism-hoodie.webp' },
      { value: 'XL', price: 686_000, stock: 30, imageAsset: 'products/uniqlo-airism-hoodie.webp' },
    ],
    translations: [
      {
        languageId: 'vi',
        name: 'Ao khoac chong nang Uniqlo AIRism UV UPF50+',
        description: 'Chat lieu luoi AIRism mat lanh, chong tia UV UPF50+ va gap gon mang theo tien loi.',
      },
      {
        languageId: 'en',
        name: 'Uniqlo AIRism UV Protection Mesh Full-Zip Hoodie',
        description: 'Cooling AIRism mesh fabric with UPF 50+ sun protection and packable pocket design.',
      },
    ],
  },
]

export const DEMO_CART_ITEMS: DemoCartItemFixture[] = [
  { buyerKey: 'buyer-demo', productKey: 'airpods-pro-2', skuValue: '', quantity: 1 },
  { buyerKey: 'buyer-demo', productKey: 'logitech-mx-master-3s', skuValue: 'Graphite', quantity: 1 },
  { buyerKey: 'buyer-demo', productKey: 'uniqlo-supima-tee', skuValue: 'White-L', quantity: 2 },
]

export const DEMO_ORDERS: DemoOrderFixture[] = [
  {
    key: 'order-delivered',
    buyerKey: 'buyer-demo',
    sellerKey: 'shop-tech',
    status: OrderStatus.DELIVERED,
    paymentStatus: PaymentStatus.SUCCESS,
    createdOffsetDays: 10,
    receiver: {
      name: 'Linh Tran',
      phone: '0908000201',
      address: '102 Nguyen Van Troi, Phu Nhuan, Ho Chi Minh City',
    },
    items: [{ productKey: 'sony-wh1000xm5', skuValue: 'Black', quantity: 1 }],
  },
  {
    key: 'order-delivery',
    buyerKey: 'buyer-demo',
    sellerKey: 'shop-fashion',
    status: OrderStatus.PENDING_DELIVERY,
    paymentStatus: PaymentStatus.SUCCESS,
    createdOffsetDays: 4,
    receiver: {
      name: 'Linh Tran',
      phone: '0908000201',
      address: '102 Nguyen Van Troi, Phu Nhuan, Ho Chi Minh City',
    },
    items: [
      { productKey: 'nike-air-force-1', skuValue: 'Triple White-41', quantity: 1 },
      { productKey: 'nike-heritage-backpack', skuValue: 'Black', quantity: 1 },
    ],
  },
  {
    key: 'order-pickup',
    buyerKey: 'buyer-demo',
    sellerKey: 'shop-tech',
    status: OrderStatus.PENDING_PICKUP,
    paymentStatus: PaymentStatus.SUCCESS,
    createdOffsetDays: 2,
    receiver: {
      name: 'Linh Tran',
      phone: '0908000201',
      address: '102 Nguyen Van Troi, Phu Nhuan, Ho Chi Minh City',
    },
    items: [{ productKey: 'apple-magsafe-case', skuValue: 'Black', quantity: 1 }],
  },
  {
    key: 'order-pending-payment',
    buyerKey: 'buyer-demo',
    sellerKey: 'shop-fashion',
    status: OrderStatus.PENDING_PAYMENT,
    paymentStatus: PaymentStatus.PENDING,
    createdOffsetDays: 0,
    receiver: {
      name: 'Linh Tran',
      phone: '0908000201',
      address: '102 Nguyen Van Troi, Phu Nhuan, Ho Chi Minh City',
    },
    items: [{ productKey: 'uniqlo-airism-hoodie', skuValue: 'L', quantity: 1 }],
  },
  {
    key: 'order-cancelled',
    buyerKey: 'buyer-demo',
    sellerKey: 'shop-tech',
    status: OrderStatus.CANCELLED,
    paymentStatus: PaymentStatus.FAILED,
    createdOffsetDays: 6,
    receiver: {
      name: 'Linh Tran',
      phone: '0908000201',
      address: '102 Nguyen Van Troi, Phu Nhuan, Ho Chi Minh City',
    },
    items: [{ productKey: 'logitech-mx-keys-s', skuValue: 'Graphite', quantity: 1 }],
  },
]

export const DEMO_CATALOG_FIXTURES: DemoCatalogFixtures = {
  users: DEMO_USERS,
  brands: DEMO_BRANDS,
  categories: DEMO_CATEGORIES,
  products: DEMO_PRODUCTS,
  cartItems: DEMO_CART_ITEMS,
  orders: DEMO_ORDERS,
}
