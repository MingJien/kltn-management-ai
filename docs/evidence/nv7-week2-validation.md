# Kiểm chứng NV7 tuần 2 · 07/12/2026

Kiểm thử dùng hồ sơ giả, tệp giả và schema PostgreSQL cô lập tạo từ Alembic. Ca tích hợp trình duyệt dùng cookie phiên thật, ClamAV cục bộ và API của nhánh.

| Kiểm chứng | Kết quả |
| --- | --- |
| Toàn bộ `pytest` | **292/292 đạt**. Bao gồm tìm và thu hồi nguồn, truy cập trái phạm vi, ghi hàng đợi khi nộp và chống tạo tác vụ trùng, mở bằng chứng đúng quyền, lọc đề tài đang mở, gợi ý chuyên môn, migration, OpenAPI và hồi quy nghiệp vụ. Lượt này dùng chế độ từ khóa để chạy lặp ổn định. |
| `nv7-week2.spec.ts` | **1/1 đạt**. GV tìm khóa luận và vào đúng hồ sơ lưu, mở hai đoạn khớp do worker tạo. SV chọn đợt, nhập kỹ năng và sở thích, mở đúng đề tài được gợi ý, rồi xem GV phù hợp và lý do trong luồng đề xuất. |
| `ai-report-live.spec.ts`, `ai-workspace.spec.ts` | **2/2 đạt** trong lượt riêng. Ca báo cáo dùng OCR kiểm PDF scan, chữ và ảnh trong Word qua API thật. Ca giao diện AI mô phỏng một số đáp ứng để kiểm lỗi và trạng thái. |
| TypeScript và Vite production build | Đạt. |
| MiniLM với dữ liệu giả | Mô hình tạo vector 384 chiều. Truy vấn “Nhận biết ảnh lá lúa bị bệnh” xếp mô tả về phân loại bệnh cây qua ảnh đầu trong ba mô tả thử. Điểm cosine làm tròn lần lượt là 0,652 cho nguồn liên quan, 0,000 cho quản lý thư viện và 0,016 cho dự báo giá nhà. |

Mẫu thử MiniLM kiểm mô hình và thứ hạng trên một truy vấn. Đánh giá độ chính xác trên kho KLTN được Khoa cho phép dùng thuộc tuần 3. Giới hạn số bản lưu, số đoạn và chế độ từ khóa dự phòng được mô tả trong [hướng dẫn vận hành](../ai/nv7-week2.md).
