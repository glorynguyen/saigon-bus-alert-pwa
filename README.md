# Nhắc xe buýt Sài Gòn

PWA nhỏ gọn để theo dõi ETA tại một trạm xe buýt TP.HCM và hiện thông báo trình duyệt khi tuyến đã chọn sắp tới. Mặc định là tuyến **20**.

## Chạy thử

Mở trang qua HTTPS hoặc chạy một web server cục bộ từ thư mục này, ví dụ:

```sh
python3 -m http.server 8000
```

Sau đó mở `http://localhost:8000`. Chọn tuyến, tìm trạm, cho phép thông báo, chọn thời gian nhắc trước và bắt đầu theo dõi. Ứng dụng kiểm tra ETA mỗi 45 giây và tránh gửi lặp thông báo cho cùng xe trong 10 phút.

## Triển khai trên GitHub Pages

Workflow trong `.github/workflows/pages.yml` tự triển khai nội dung tĩnh khi push lên nhánh `main`. Sau khi bật Pages dùng GitHub Actions trong Settings → Pages, mở URL được GitHub cấp và cài PWA từ trình duyệt.

## Giới hạn

- API ETA lấy từ EBMS: `https://apicms.ebms.vn/prediction/predictbystopid/{stopId}`. Danh sách trạm lấy từ `https://apicms.ebms.vn/businfo/getstopsinbounds/{minLng}/{minLat}/{maxLng}/{maxLat}`.
- Đây là API backend của cổng [buyttphcm.com.vn](https://buyttphcm.com.vn), không phải API công khai có cam kết ổn định. Trình duyệt có thể bị CORS/WAF chặn; ứng dụng báo lỗi thay vì giả lập ETA.
- Nhắc nhở chỉ đáng tin khi trang/PWA đang mở và được hệ điều hành giữ hoạt động. Trình duyệt có thể tạm dừng tab nền; web push đáng tin cậy khi đã đóng ứng dụng cần một máy chủ push, không có trong phiên bản này.
- ETA phụ thuộc dữ liệu vận hành và tình hình giao thông, nên chỉ mang tính tham khảo.

## Kiểm tra

```sh
node --test
```
