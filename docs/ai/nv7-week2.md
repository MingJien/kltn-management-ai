# NV7 tuần 2 – Tìm kiếm, tương đồng và gợi ý

| Câu hỏi kỹ thuật | Quyết định triển khai |
| --- | --- |
| Xử lý truy vấn tiếng Việt có thuật ngữ tiếng Anh thế nào? | Dùng khớp mã/tiêu đề và từ khóa chuẩn hóa dấu, kết hợp MiniLM đa ngôn ngữ bằng RRF. Xếp kết quả kho được phép xem trước. Các nguồn bên ngoài đã công bố được lấy từ Qdrant khi cấu hình và còn chỗ trong danh sách. |
| Đối chiếu hai đoạn gần nghĩa thế nào để GV thấy căn cứ? | Giữ vị trí trang PDF hoặc đoạn/dòng bảng DOCX, so cụm từ và so nghĩa. Điều kiện gợi ý gần nghĩa kết hợp độ gần vector với từ chung. GV xem đoạn khớp ở hai phía. |
| Xếp gợi ý đề tài và GVHD theo tín hiệu nào? | Đề tài ưu tiên hướng quan tâm, bổ sung tín hiệu từ các kỹ năng mong muốn. GVHD dùng chuyên môn đã xác nhận, với kiểm tra phạm vi và sức hướng dẫn. |

## Luồng sử dụng

- Tại **Kho khóa luận nội bộ**, chọn **Tìm theo nội dung đề tài** để mở tìm đề tài tương đồng. Kết quả kho dẫn về hồ sơ, có mã và số phiên bản. Bản mới nhất đã duyệt, qua quét và đúng quyền mới xuất hiện.
- Tại **Khóa luận → Nộp tài liệu → Cuốn báo cáo**, mở **Đối chiếu với kho khóa luận** trên phiên bản cần xem. Bản nộp sạch tự vào hàng đợi. Bản cũ chưa chạy và tác vụ đã thất bại có thể được yêu cầu từ giao diện. Nguồn đối chiếu hiển thị theo quyền đọc tại thời điểm xem kết quả.
- Tại **Đề tài → Gợi ý đề tài cho tôi**, chọn đợt, nhập hướng quan tâm và kỹ năng. Hệ thống xét đủ điều kiện đăng ký, trạng thái đề tài, chỗ trống và sức hướng dẫn. Nút mở kết quả dẫn tới luồng đăng ký hiện hành.
- Khi SV mở **Tự đề xuất đề tài**, danh sách GV cập nhật theo nội dung đã nhập. GV phù hợp được gắn dấu và có lý do từ chuyên môn đã xác nhận. Việc tiếp nhận vẫn qua quy trình của bộ môn.

## Vận hành

Với CSDL đã có, áp dụng migration bằng `python -m alembic upgrade head`. Revision `20261207_0036` tạo bảng `report_similarity_job`. Dòng tác vụ được ghi cùng giao dịch với bản nộp sạch. Khóa hàng PostgreSQL và `SKIP LOCKED` điều phối các worker. Tác vụ lỗi thử lại tối đa ba lần, với thời gian chờ tăng dần. Khi worker dừng trước khi commit, worker khác có thể nhận lại. Khi số phiên bản thay đổi, tác vụ và kết quả vẫn gắn với phiên bản ban đầu.

Để chạy ngữ nghĩa cục bộ, đặt `FASTEMBED_CACHE_PATH` đến thư mục ngoài Git rồi nạp mô hình một lần trước khi chạy API.

```powershell
$env:FASTEMBED_CACHE_PATH = "$PWD/local/fastembed"
python -c "from backend.ai.index import FastEmbedProvider; FastEmbedProvider()"
python -m tools.run_demo_api
```

Mô hình dùng dữ liệu tại máy chủ. API ưu tiên cache local, dùng xếp hạng từ khóa khi mô hình chưa nạp được. Có thể đặt `KLTN_NV7_EMBEDDING=false` để chủ động chạy theo từ khóa và `KLTN_NV7_WORKER=false` để tạm dừng đối chiếu nền trong thời gian bảo trì. Qdrant phục vụ tập công trình nhập ngoài đã công bố. Tìm trên kho quản lý dùng phiên bản và quyền PostgreSQL trực tiếp, với cache vector trong tiến trình. Nguồn thử nghiệm được đánh dấu `evaluation_only` trong Qdrant được loại khỏi tìm kiếm tuần 2.

## Phạm vi đọc và đánh giá

- Xếp hạng ngữ nghĩa chạy tối đa 160 ứng viên kho hoặc đề tài mỗi lượt. Khớp từ khóa xét các bản hợp lệ trong phạm vi. Kết quả xếp theo mức liên quan.
- Đối chiếu nền xử lý tối đa tám bản lưu cùng bộ môn mỗi lượt, ưu tiên tiêu đề gần. Giới hạn mỗi tài liệu là 120 đoạn và kế thừa giới hạn 60 trang PDF, 24 ảnh của bộ đọc. Màn kết quả báo khi chưa đọc đủ phạm vi người xem. Kết quả dùng để GV kiểm tra và hướng dẫn sửa. Mức gần nghĩa và độ trùng cụm từ thuộc hai loại bằng chứng riêng.
- DOCX giữ vị trí đoạn và bảng. OCR dùng Tesseract nếu máy chủ có mô hình ngôn ngữ. Khi không đọc được ảnh hoặc một phần tệp, hiển thị phạm vi đã đọc trên kết quả.
- Chất lượng mô hình cần được đo tiếp trên tập KLTN mà Khoa cho phép dùng. Báo cáo tuần 3 có thể ghi tỷ lệ tìm đúng trong top 3, tỷ lệ bỏ sót và báo nhầm theo cặp đoạn, cùng số mẫu đã dùng. Giữ riêng các ca cùng lĩnh vực nhưng viết độc lập và các ca chỉ trùng mẫu của Khoa.
