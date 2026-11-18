# Giới thiệu dự án

Thiết kế 1 website bán hàng tương tự Shopee với các chức năng sau:

- Có 3 vai trò chính: Khách hàng, Người bán (Seller), Admin
- Admin có thể quản lý tất cả các chức năng của website
- Người bán có thể đăng sản phẩm, quản lý sản phẩm, xem lịch sử bán hàng đánh giá khách hàng
- Khách hàng có thể xem sản phẩm, thêm vào giỏ hàng, mua hàng, xem lịch sử mua hàng, đánh giá sản phẩm

## Một số chức năng đặc biệt

- Sử dụng Access Token và Refresh Token cho Authentication, nhưng vẫn quản lý được số lượng thiết bị đăng nhập
- Áp dụng xác thực 2 yếu tố (2FA)
- Phân quyền dựa trên Role và Permission
- Sản phẩm chứa nhiều biến thể như size, màu, số lượng, giá, ... (Product Variant)
- Thanh toán đơn hàng online bằng mã QR Code - Sepay, Casso, https://payos.vn/
- Gửi mail thông báo định kỳ cho khách hàng khi có sản phẩm mới (Cron Job)
