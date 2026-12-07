import { expect, test, type Browser } from "@playwright/test";

const accounts = JSON.parse(process.env.KLTN_E2E_ACCOUNTS_JSON || "{}");

async function signIn(browser: Browser, name: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto("/");
  await page.getByLabel("Email", { exact: true }).fill(accounts[name].email);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(accounts[name].password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Tổng quan", exact: true })).toBeVisible();
  return { context, page };
}

test("NV7: tìm bản lưu theo quyền, đọc bằng chứng từ worker và mở đề tài được gợi ý", async ({ browser }) => {
  test.setTimeout(120000);
  const [gv, sv] = await Promise.all([signIn(browser, "gv"), signIn(browser, "sv2")]);
  const reportId = process.env.KLTN_E2E_NV7_REPORT;
  const archiveId = process.env.KLTN_E2E_NV7_ARCHIVE;
  const roundId = process.env.KLTN_E2E_NV7_ROUND;
  expect(reportId && archiveId && roundId).toBeTruthy();
  try {
    await gv.page.goto("/ai?tab=similarity");
    await gv.page.getByLabel("Tên / ý tưởng đề tài").fill("YOLOv8");
    await gv.page.getByRole("button", { name: "Tìm kiếm", exact: true }).click();
    await expect(gv.page.getByRole("heading", { name: /Phân loại ảnh lá bằng YOLOv8/ })).toBeVisible();
    await gv.page.getByRole("link", { name: "Mở hồ sơ lưu" }).click();
    await expect(gv.page).toHaveURL(new RegExp(`/repository\\?focus=${archiveId}`));

    await gv.page.goto(`/theses/${reportId}?section=submissions&kind=REPORT`);
    await gv.page.getByText("Đối chiếu với kho khóa luận", { exact: true }).click();
    await expect(gv.page.getByText("Trùng cụm từ", { exact: true })).toBeVisible({ timeout: 45000 });
    await expect(gv.page.getByRole("link", { name: "Phân loại ảnh lá bằng YOLOv8 · Bản lưu 1" })).toBeVisible();
    await expect(gv.page.getByText(/Nhóm dùng bộ lọc trung vị/)).toHaveCount(2);

    await sv.page.goto("/topics");
    await sv.page.getByText("Gợi ý đề tài cho tôi", { exact: true }).click();
    await sv.page.getByLabel("Đợt đăng ký", { exact: true }).selectOption(roundId!);
    await sv.page.getByLabel("Hướng bạn muốn làm").fill("xử lý ảnh");
    await sv.page.getByLabel("Kỹ năng bạn đã có").fill("Python");
    await sv.page.getByRole("button", { name: "Xem gợi ý" }).click();
    const recommendation = sv.page.getByRole("link", { name: /E2E-NV7-MO · Xử lý ảnh/ });
    await expect(recommendation).toBeVisible();
    await recommendation.click();
    await expect(sv.page.getByRole("dialog")).toContainText("Xử lý ảnh nhận diện bệnh cây");
    await sv.page.goto("/topics");
    await sv.page.getByRole("button", { name: "Tự đề xuất đề tài", exact: true }).click();
    const dialog = sv.page.getByRole("dialog");
    await dialog.getByLabel("Tên đề tài", { exact: true }).fill("Ứng dụng thị giác máy tính nhận diện lá");
    const choice = dialog.getByRole("option", { name: /Phù hợp/ }).first();
    await expect(choice).toBeAttached();
    await dialog.getByLabel("GV mong muốn tiếp nhận").selectOption(await choice.getAttribute("value") || "");
    await expect(dialog.getByText(/Chuyên môn đã xác nhận phù hợp: Thị giác máy tính/)).toBeVisible();
  } finally {
    await Promise.all([gv.context.close(), sv.context.close()]);
  }
});
