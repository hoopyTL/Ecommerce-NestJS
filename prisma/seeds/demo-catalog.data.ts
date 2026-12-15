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
        address: '65 Lê Lợi, Quận 1, TP. Hồ Chí Minh',
        description: 'Gian hàng chính hãng chuyên thiết bị Apple, Samsung, Sony và phụ kiện bàn làm việc.',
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
        address: '28 Hai Bà Trưng, Quận Hoàn Kiếm, Hà Nội',
        description: 'Bộ sưu tập giày thể thao, trang phục tối giản và balo ứng dụng hằng ngày.',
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
        address: '102 Nguyễn Văn Trỗi, Quận Phú Nhuận, TP. Hồ Chí Minh',
        description: 'Tài khoản khách hàng mẫu dùng cho showcase giỏ hàng và đơn hàng.',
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
      { languageId: 'vi', name: 'Apple', description: 'Hệ sinh thái iPhone, MacBook, iPad và thiết bị đeo cao cấp.' },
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
        description: 'Thiết bị di động Galaxy, điện thoại gập và đồng hồ thông minh.',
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
        description: 'Tai nghe chống ồn chủ động và thiết bị âm thanh độ phân giải cao.',
      },
      { languageId: 'en', name: 'Sony', description: 'Active noise-canceling headphones and high-resolution audio.' },
    ],
  },
  {
    key: 'logitech',
    name: 'Logitech',
    logoAsset: 'brands/logitech.webp',
    translations: [
      { languageId: 'vi', name: 'Logitech', description: 'Chuột và bàn phím không dây dòng MX cho dân chuyên nghiệp.' },
      { languageId: 'en', name: 'Logitech', description: 'MX wireless mice and keyboards crafted for productivity.' },
    ],
  },
  {
    key: 'nike',
    name: 'Nike',
    logoAsset: 'brands/nike.webp',
    translations: [
      { languageId: 'vi', name: 'Nike', description: 'Giày thể thao, giày chạy bộ và balo chính hãng.' },
      { languageId: 'en', name: 'Nike', description: 'Performance running footwear, classic sneakers, and carry.' },
    ],
  },
  {
    key: 'uniqlo',
    name: 'Uniqlo',
    logoAsset: 'brands/uniqlo.webp',
    translations: [
      { languageId: 'vi', name: 'Uniqlo', description: 'Trang phục LifeWear tối giản từ Nhật Bản.' },
      { languageId: 'en', name: 'Uniqlo', description: 'Minimalist Japanese LifeWear apparel for daily comfort.' },
    ],
  },
  {
    key: 'adidas',
    name: 'Adidas',
    logoAsset: 'brands/adidas.webp',
    translations: [
      { languageId: 'vi', name: 'Adidas', description: 'Dòng giày Originals biểu tượng và công nghệ đệm BOOST.' },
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
        name: 'Thiết bị điện tử',
        description: 'Điện thoại, máy tính xách tay, máy tính bảng và âm thanh.',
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
      { languageId: 'vi', name: 'Thời trang', description: 'Áo thun, áo khoác và giày thể thao chính hãng.' },
      { languageId: 'en', name: 'Fashion', description: 'Everyday apparel, outerwear, and sneakers.' },
    ],
  },
  {
    key: 'accessories',
    name: 'Accessories',
    logoAsset: 'categories/accessories.webp',
    parentKey: null,
    translations: [
      { languageId: 'vi', name: 'Phụ kiện', description: 'Đồng hồ thông minh, ốp lưng và balo di chuyển.' },
      { languageId: 'en', name: 'Accessories', description: 'Smartwatches, protective cases, and everyday backpacks.' },
    ],
  },
  {
    key: 'workspace',
    name: 'Workspace',
    logoAsset: 'categories/workspace.webp',
    parentKey: null,
    translations: [
      { languageId: 'vi', name: 'Bàn làm việc', description: 'Bàn phím, chuột công thái học và phụ kiện văn phòng.' },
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
      { languageId: 'vi', name: 'Điện thoại thông minh', description: 'Điện thoại flagship và màn hình gập.' },
      { languageId: 'en', name: 'Smartphones', description: 'Flagship and foldable smartphones.' },
    ],
  },
  {
    key: 'laptops',
    name: 'Laptops',
    logoAsset: 'categories/laptops.webp',
    parentKey: 'electronics',
    translations: [
      { languageId: 'vi', name: 'Máy tính xách tay', description: 'Ultrabook mỏng nhẹ và máy tính bảng.' },
      { languageId: 'en', name: 'Laptops', description: 'Ultraportable laptops and pro tablets.' },
    ],
  },
  {
    key: 'audio',
    name: 'Audio',
    logoAsset: 'categories/audio.webp',
    parentKey: 'electronics',
    translations: [
      { languageId: 'vi', name: 'Âm thanh', description: 'Tai nghe ANC, true wireless và loa di động.' },
      { languageId: 'en', name: 'Audio', description: 'ANC headphones, earbuds, and portable speakers.' },
    ],
  },
  {
    key: 'tshirts',
    name: 'T-Shirts',
    logoAsset: 'categories/tshirts.webp',
    parentKey: 'fashion',
    translations: [
      { languageId: 'vi', name: 'Áo thun', description: 'Áo thun cotton cao cấp mặc hằng ngày.' },
      { languageId: 'en', name: 'T-Shirts', description: 'Supima cotton and breathable daily tees.' },
    ],
  },
  {
    key: 'sneakers',
    name: 'Sneakers',
    logoAsset: 'categories/sneakers.webp',
    parentKey: 'fashion',
    translations: [
      { languageId: 'vi', name: 'Giày thể thao', description: 'Giày lifestyle cổ điển và giày chạy bộ.' },
      { languageId: 'en', name: 'Sneakers', description: 'Lifestyle classics and road running shoes.' },
    ],
  },
  {
    key: 'outerwear',
    name: 'Outerwear',
    logoAsset: 'categories/outerwear.webp',
    parentKey: 'fashion',
    translations: [
      { languageId: 'vi', name: 'Áo khoác', description: 'Áo khoác chống nắng và hoodie nhẹ.' },
      { languageId: 'en', name: 'Outerwear', description: 'Breathable zip hoodies and lightweight layers.' },
    ],
  },
  {
    key: 'backpacks',
    name: 'Backpacks',
    logoAsset: 'categories/backpacks.webp',
    parentKey: 'accessories',
    translations: [
      { languageId: 'vi', name: 'Balo', description: 'Balo đựng laptop và đi làm hằng ngày.' },
      { languageId: 'en', name: 'Backpacks', description: 'Laptop-ready commute and travel backpacks.' },
    ],
  },
  {
    key: 'smartwatches',
    name: 'Smartwatches',
    logoAsset: 'categories/smartwatches.webp',
    parentKey: 'accessories',
    translations: [
      { languageId: 'vi', name: 'Đồng hồ thông minh', description: 'Theo dõi sức khỏe và tập luyện.' },
      { languageId: 'en', name: 'Smartwatches', description: 'Health tracking and fitness wearables.' },
    ],
  },
  {
    key: 'phone-cases',
    name: 'Phone Cases',
    logoAsset: 'categories/phone-cases.webp',
    parentKey: 'accessories',
    translations: [
      { languageId: 'vi', name: 'Ốp lưng điện thoại', description: 'Ốp lưng MagSafe và bảo vệ chống sốc.' },
      { languageId: 'en', name: 'Phone Cases', description: 'MagSafe silicone and protective cases.' },
    ],
  },
  {
    key: 'peripherals',
    name: 'Peripherals',
    logoAsset: 'categories/peripherals.webp',
    parentKey: 'workspace',
    translations: [
      { languageId: 'vi', name: 'Thiết bị ngoại vi', description: 'Chuột không dây và bàn phím đa kết nối.' },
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
        name: 'iPhone 16 Pro Khung Titan Chính Hãng',
        description: 'Chip A18 Pro, camera 48MP Fusion, nút Điều khiển Camera và khung titan cao cấp.',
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
        name: 'iPhone 16 Plus Màn Hình 6.7 inch',
        description: 'Thời lượng pin vượt trội, chip A18 và màn hình Super Retina XDR sắc nét.',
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
        description: 'Thiết kế không quạt im lặng, pin lên đến 18 giờ và hiệu năng Apple M3.',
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
        description: 'Màn hình Liquid Retina XDR 120Hz, 3 cổng Thunderbolt 4 và hiệu năng đồ họa M4.',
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
        description: 'Hỗ trợ Apple Pencil Pro, camera ngang Center Stage và chip M2 mượt mà.',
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
        name: 'Tai nghe AirPods Pro 2 Cổng USB-C',
        description: 'Chip H2 chống ồn chủ động gấp đôi, âm thanh thích ứng và hộp sạc MagSafe USB-C.',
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
        description: 'Màn hình OLED góc rộng mỏng nhẹ, sạc nhanh 80% trong 30 phút và cảm biến sức khỏe toàn diện.',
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
        name: 'Ốp lưng Silicone MagSafe Chính Hãng Apple',
        description: 'Bề mặt silicone mềm mịn, lót microfiber chống trầy và vòng nam châm MagSafe chính xác.',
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
        description: 'Bút S Pen tích hợp, camera 200MP zoom quang học và bộ tính năng Galaxy AI.',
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
        description: 'Thiết kế gập gọn thời trang, màn hình ngoài FlexWindow và camera 50MP sắc nét.',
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
        name: 'Máy tính bảng Samsung Galaxy Tab S10+',
        description: 'Màn hình Dynamic AMOLED 2X chống chói 12.4 inch, kèm bút S Pen và kháng nước IP68.',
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
        name: 'Đồng hồ thông minh Samsung Galaxy Watch 7',
        description: 'Cảm biến BioActive thế hệ mới, GPS tần số kép và phân tích giấc ngủ chuyên sâu.',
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
        name: 'Tai nghe chụp tai chống ồn Sony WH-1000XM5',
        description: '8 micro chống ồn hàng đầu, kết nối đa điểm và thời lượng pin đến 30 giờ.',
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
        description: 'Thiết kế nhỏ gọn êm ái, hỗ trợ LDAC Hi-Res Audio và chống ồn chủ động vượt trội.',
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
        name: 'Loa Bluetooth di động Sony LinkBuds Speaker',
        description: 'Màng loa X-Balanced trong trẻo, đế sạc tiện lợi và chống tia nước IPX4.',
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
        name: 'Chuột không dây Logitech MX Master 3S',
        description: 'Cảm biến 8.000 DPI trên kính, cuộn điện từ MagSpeed và nút bấm yên tĩnh.',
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
        name: 'Bàn phím không dây Logitech MX Keys S',
        description: 'Phím lõm ôm ngón tay, đèn nền thông minh tự bật và chuyển nhanh 3 thiết bị.',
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
        name: "Giày Sneaker Nike Air Force 1 '07",
        description: 'Da hạt cao cấp, bộ đệm Nike Air êm ái và kiểu dáng biểu tượng dễ phối đồ.',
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
        name: 'Giày chạy bộ Nike Air Zoom Pegasus 41',
        description: 'Bộ đệm ReactX đàn hồi cao kết hợp hai túi khí Air Zoom và thân lưới thoáng khí.',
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
        name: 'Balo Nike Heritage 25L Ngăn Laptop 15 inch',
        description: 'Vải polyester dệt dày bền bỉ, ngăn chống sốc laptop 15 inch và quai đeo êm ái.',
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
        name: 'Giày chạy bộ Adidas Ultraboost 5',
        description: 'Đế giữa Light BOOST siêu nhẹ, thân Primeknit ôm chân và đế ngoài cao su Continental.',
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
        name: 'Giày Adidas Originals Samba OG',
        description: 'Da mềm phối mũi da lộn chữ T cổ điển và đế gum bám sàn đặc trưng.',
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
        name: 'Áo thun cổ tròn Uniqlo 100% Cotton Supima',
        description: 'Sợi bông Supima dài mượt, ít xù lông và phom dáng tối giản mặc quanh năm.',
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
        name: 'Áo khoác chống nắng Uniqlo AIRism UV UPF50+',
        description: 'Chất liệu lưới AIRism mát lạnh, chống tia UV UPF50+ và gấp gọn mang theo tiện lợi.',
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
