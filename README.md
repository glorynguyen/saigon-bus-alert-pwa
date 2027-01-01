# Nhắc xe buýt Sài Gòn

PWA nhỏ gọn để theo dõi ETA tại một trạm xe buýt TP.HCM và hiện thông báo trình duyệt khi tuyến đã chọn sắp tới. Mặc định là tuyến **20**; có thể tìm tuyến khác và đổi chiều đi, kèm bản đồ, danh sách trạm và vị trí xe ước tính.

## Chạy thử

Mở trang qua HTTPS hoặc chạy một web server cục bộ từ thư mục này, ví dụ:

```sh
python3 -m http.server 8000
```

Sau đó mở `http://localhost:8000`. Chọn tuyến, tìm trạm, cho phép thông báo, chọn thời gian nhắc trước và bắt đầu theo dõi. Ứng dụng kiểm tra ETA mỗi 45 giây và tránh gửi lặp thông báo cho cùng xe trong 10 phút.

## Phiên bản và cập nhật trong app

Phiên bản SemVer hiện tại nằm ở `version.json` và thẻ `app-version` trong `index.html`; tăng phiên bản ở cả hai nơi cho mỗi bản phát hành. Ứng dụng kiểm tra `version.json` khi mở app, khi quay lại app và mỗi phút khi app đang mở. Khi phát hiện phiên bản mới hơn, app hiện nút cập nhật; thao tác này tải lại app và đăng ký service worker mới.

## Triển khai trên Cloudflare Pages

Kết nối repository với Cloudflare Pages, chọn framework preset **None**, để build command trống và thư mục output là `/`. Cloudflare tự triển khai các hàm trong `functions/` cùng trang tĩnh; các hàm này chuyển tiếp request tới EBMS cùng origin để tránh lỗi CORS trên trình duyệt.

## Giới hạn

- API ETA và danh sách trạm được proxy qua Cloudflare Pages Functions tới EBMS: `https://apicms.ebms.vn/prediction/predictbystopid/{stopId}` và `https://apicms.ebms.vn/businfo/getstopsinbounds/{minLng}/{minLat}/{maxLng}/{maxLat}`.
- Đây là API backend của cổng [buyttphcm.com.vn](https://buyttphcm.com.vn), không phải API công khai có cam kết ổn định. Trình duyệt có thể bị CORS/WAF chặn; ứng dụng báo lỗi thay vì giả lập ETA.
- Nếu EBMS chặn kết nối từ Cloudflare Pages, Functions trả lỗi HTTP 502 rõ ràng; khi đó cần một backend/proxy được EBMS cho phép.
- Nhắc nhở chỉ đáng tin khi trang/PWA đang mở và được hệ điều hành giữ hoạt động. Trình duyệt có thể tạm dừng tab nền; web push đáng tin cậy khi đã đóng ứng dụng cần một máy chủ push, không có trong phiên bản này.
- ETA phụ thuộc dữ liệu vận hành và tình hình giao thông, nên chỉ mang tính tham khảo.
- Bản đồ dùng nền OpenStreetMap; danh sách trạm và đường đi của từng chiều lấy từ EBMS.
- EBMS không trả toạ độ xe, nên vị trí xe trên bản đồ được ước tính theo khoảng cách còn lại tới trạm.

## Kiểm tra

```sh
node --test
```
