# AutoClick – bấm hộ (tiện ích Brave chạy local)

Tự chọn ô tròn (radio) và bấm nút theo **chữ hiển thị trên trang**, lặp lại nhiều lần. Tiện ích không bấm theo toạ độ màn hình, nên nút đổi chỗ, phải cuộn mới thấy hay hiện ra chậm thì vẫn tìm đúng.

## Cài vào Brave (làm 1 lần)

1. Mở `brave://extensions`.
2. Bật **Developer mode** (góc phải trên).
3. Bấm **Load unpacked** và chọn thư mục `LaiXe/autoclick/extension`.
4. Tuỳ chọn: bấm biểu tượng mảnh ghép trên thanh công cụ rồi ghim AutoClick.

Sau khi sửa code, bấm ↻ trên thẻ AutoClick trong `brave://extensions` rồi F5 trang đang dùng.

## Dùng

- Mở trang cần làm, bấm icon AutoClick hoặc **⌥⇧A** (Alt+Shift+A). Bảng hiện ở góc phải dưới; kéo thanh tiêu đề để dời chỗ.
- Kịch bản mặc định gồm 2 bước: **◉ Ô tròn thứ 1** rồi **▣ Bấm “Tiếp”**. Sửa số thứ tự hoặc chữ cho đúng ý.
- Hoặc bấm **🎯 Chỉ trên trang** rồi click vào ô tròn / nút muốn tự bấm, tiện ích tự thêm bước. Cú click này bị chặn lại, không lọt xuống trang.
- **▶ Chạy** lặp tới khi hết việc. **Chạy 1 vòng** để thử. **■ Dừng** hoặc phím **Esc** để dừng.
- Kịch bản tự lưu riêng cho từng trang web. Nút **{ } JSON** để xem, sửa hoặc chép kịch bản.

| Bước | Ý nghĩa |
|---|---|
| ◉ Ô tròn | **thứ** N (1, 2, 3…; -1 là đáp án cuối), **có chữ** (vd `Cả hai biển`, gõ không dấu cũng được), hoặc **ngẫu nhiên**. “mọi câu trên trang”: trang có nhiều câu thì chọn ở tất cả. “chỉ câu chưa chọn”: bỏ qua câu đã chọn, và chờ câu mới hiện ra |
| ▣ Bấm | **chữ**: trùng chữ trên nút (không phân biệt hoa thường; bỏ qua số thứ tự, dấu câu, mũi tên `›`). **chữ chứa**: nút có chứa chữ đó. **CSS**: selector. “chờ trang đổi”: bấm xong chờ nội dung đổi và trang yên rồi mới sang bước sau |
| ⏱ Chờ | chờ N giây (mặc định 60), bảng đếm ngược “còn … giây”. Trong JSON lưu theo mili giây: `"ms": 60000` |
| ⏳ Chờ thấy chữ | chờ tới khi chữ đó hiện ra |
| ✋ Dừng nếu thấy | gặp chữ này (vd `Hoàn thành`, `Kết quả`) thì dừng |

“không thấy thì bỏ qua” dùng cho popup lúc có lúc không; bước đó chỉ chờ 0,8 giây.

Ví dụ kịch bản cho bài trắc nghiệm có popup giữa bài (dán vào ô JSON):

```json
{
  "repeat": 0, "gap": 300, "timeout": 10,
  "steps": [
    { "type": "stopIf", "value": "Hoàn thành" },
    { "type": "click", "by": "text", "value": "Đồng ý", "optional": true, "waitChange": true },
    { "type": "radio", "by": "index", "value": "3", "all": true, "skipAnswered": true },
    { "type": "click", "by": "text", "value": "Tiếp", "waitChange": true }
  ]
}
```

Chọn đáp án có chữ “Biển 1.”, đợi 60 giây rồi mới bấm nút “Tiếp” (nút nền xanh, không phải “Tiếp theo”):

```json
{
  "repeat": 0, "gap": 300, "timeout": 10,
  "steps": [
    { "type": "radio", "by": "text", "value": "Biển 1." },
    { "type": "wait", "ms": 60000 },
    { "type": "click", "by": "text", "value": "Tiếp", "waitChange": true }
  ]
}
```

`repeat` 0 là chạy tới khi hết, `gap` là thời gian nghỉ giữa các bước (ms), `timeout` là số giây tối đa chờ một phần tử.

## Cách tìm đúng phần tử khi nút không cố định

- Tiện ích đọc cấu trúc trang (DOM) chứ không nhìn pixel. Nó tìm theo **loại phần tử** (radio, `role="radio"`, label, button, link, div có `cursor:pointer`…) kết hợp **chữ hiển thị**. Trang nào chỉ vẽ vòng tròn bằng CSS thì nó dò các phần tử tròn nhỏ nằm cạnh chữ.
- Bỏ qua phần tử bị ẩn, nút mồi có chữ gần giống (`Tiếp tục sau`) và chữ thường trong đoạn văn.
- Trước khi bấm: chờ phần tử xuất hiện, chờ nút hết bị khoá (disabled), cuộn nó ra giữa màn hình. Sau khi bấm: kiểm tra lại ô đã được chọn chưa, trang đã sang câu khác chưa. Đồng hồ đếm ngược trên trang không bị tính là “trang đã đổi”.
- Chữ tiếng Việt dựng sẵn hay tổ hợp (NFC/NFD) đều khớp.
- Tìm được cả trong iframe cùng tên miền và Shadow DOM.
- Nếu bấm “Tiếp” làm tải lại cả trang, bộ chạy nhớ đang ở bước nào và chạy tiếp.

## Thử trên trang demo

```bash
cd ~/Desktop/LaiXe/autoclick
python3 -m http.server 8765
```

Mở http://localhost:8765/demo/quiz.html. Trang có 12 câu, 4 kiểu ô tròn, 3 kiểu nút “Tiếp” đổi chỗ mỗi câu (có lúc nằm xa phải cuộn), link mồi “Tiếp tục sau”, popup “Đồng ý” sau câu 4 và đồng hồ đếm ngược. Thêm `?mode=reload` để mỗi câu tải lại cả trang.

## Kiểm thử tự động

```bash
node test/run.mjs
```

Lệnh này mở Chromium chạy ẩn, nạp tiện ích thật rồi chạy trên trang demo (dùng `playwright-core` có sẵn trong `../webtest`). `node test/run.mjs engine` chỉ chạy phần dò phần tử.

## Giới hạn

- Nên để tab đang chạy hiển thị trên màn hình. Brave làm chậm hẳn các tab nền.
- Hộp thoại gốc của trình duyệt (`alert`, `confirm`) làm trang đứng lại; phải bấm OK bằng tay.
- Không vào được iframe khác tên miền. Không chạy trên trang `brave://` và cửa hàng tiện ích.
- Cú bấm là sự kiện giả lập (`isTrusted = false`). React, Ant Design, Vue… vẫn nhận bình thường; trang nào cố tình chặn loại sự kiện này thì sẽ không bấm được.

## Vì sao không làm app .dmg

App macOS chỉ nhìn thấy màn hình, nên phải bấm theo toạ độ hoặc nhận dạng hình ảnh/chữ (OCR). Nút đổi chỗ, cuộn trang, zoom hay đổi cỡ cửa sổ là lệch, và app còn cần quyền Accessibility lẫn Screen Recording. Tiện ích đọc thẳng cấu trúc trang nên biết chính xác nút nào là nút nào. Chỉ khi cần điều khiển ứng dụng không phải web thì mới đáng làm app .dmg.

## Tệp

| Tệp | Nội dung |
|---|---|
| `extension/manifest.json` | khai báo tiện ích (Manifest V3) |
| `extension/engine.js` | tìm ô tròn / nút theo chữ, bấm, chờ, kiểm tra |
| `extension/panel.js` | bảng điều khiển, bộ chạy kịch bản, chế độ 🎯 |
| `extension/background.js` | bấm icon thì bật/tắt bảng |
| `demo/quiz.html` | trang trắc nghiệm giả để thử |
| `test/cases.html`, `test/run.mjs` | kiểm thử tự động |
