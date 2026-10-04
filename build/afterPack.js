/*!
 * Сторож
 * © 2026 MILAMABI. Все права защищены.
 */
// Подпись приложения на Mac без сертификата Apple (ad-hoc) — так же, как в Playhead.
// Постоянное требование «это app.malimabi.storozh», чтобы macOS не забывала
// разрешение на папку Загрузки после каждого обновления.
const { execFileSync } = require("child_process");
const path = require("path");

const BUNDLE_ID = "app.malimabi.storozh";

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== "darwin") return;
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", app], { stdio: "inherit" });
  execFileSync("codesign", ["--force", "--sign", "-", "--identifier", BUNDLE_ID,
    "-r=designated => identifier \"" + BUNDLE_ID + "\"", app], { stdio: "inherit" });
  execFileSync("codesign", ["--verify", "--deep", "--strict", "--verbose=2", app], { stdio: "inherit" });
};
