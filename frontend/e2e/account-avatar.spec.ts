import { expect, test, type Page } from "@playwright/test";

const accounts: Record<string, {email:string; password:string}> = JSON.parse(process.env.KLTN_E2E_ACCOUNTS_JSON || "{}");

async function signIn(page: Page, key: string) {
  await page.goto("/");
  await page.getByLabel("Email", {exact:true}).fill(accounts[key].email);
  await page.getByLabel("Mật khẩu", {exact:true}).fill(accounts[key].password);
  await page.getByRole("button", {name:"Đăng nhập", exact:true}).click();
  await expect(page.getByRole("heading", {name:"Tổng quan", exact:true})).toBeVisible();
}

test("Lưu ảnh tài khoản qua lần đăng nhập và mở đúng mã nhật ký", async ({page}) => {
  await signIn(page, "sv1");
  await page.goto("/account");
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const paint = canvas.getContext("2d")!;
    paint.fillStyle = "#526f87";
    paint.fillRect(0, 0, 64, 64);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.getByLabel("Ảnh đại diện tài khoản", {exact:true}).setInputFiles({
    name:"anh-demo.png", mimeType:"image/png", buffer:Buffer.from(png,"base64"),
  });
  await page.getByRole("button",{name:"Lưu ảnh đại diện",exact:true}).click();
  await expect(page.getByText("Đã lưu ảnh đại diện.",{exact:true})).toBeVisible({timeout:20_000});
  const displayed = page.locator('header img[src*="/api/v1/account/avatar"]');
  await expect(displayed).toBeVisible();
  const before = await displayed.getAttribute("src");
  await page.getByRole("button",{name:"Xem hồ sơ cá nhân"}).click();
  await page.getByRole("dialog",{name:"Hồ sơ cá nhân"})
    .getByRole("button",{name:"Đăng xuất",exact:true}).click();
  await signIn(page,"sv1");
  await expect(displayed).toHaveAttribute("src", before!);
  await expect.poll(()=>displayed.evaluate((image: HTMLImageElement)=>image.naturalWidth)).toBe(512);
  await page.goto("/activity");
  const event = page.getByRole("article").filter({hasText:"Cập nhật ảnh đại diện tài khoản"});
  await event.getByText("Mã tra cứu",{exact:true}).click();
  await event.locator('a[title="Tra cứu sự kiện này"]').click();
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(event.getByRole("link",{name:"Mở hồ sơ liên quan"})).toHaveAttribute("href","/account");
  await event.locator('a[title="Xem lịch sử hồ sơ này"]').click();
  await expect(event).toBeVisible();
  await expect(page).toHaveURL(/resource_type=user_account/);
});
