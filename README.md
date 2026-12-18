# LIV Cashier

نظام نقاط بيع وإدارة متجر متكامل بواجهة عربية كاملة واتجاه RTL، مبني باستخدام **React 19** و**TanStack Router** و**Tailwind CSS v4**، ومُعبّأ كتطبيق سطح مكتب لويندوز عبر **Rust / Tauri v2**.

## نسخة سطح المكتب (Rust / Tauri v2)

مسار البناء الرسمي لتطبيق ويندوز (`.exe`) موضّح بالكامل في ملف [`README-RUST.md`](./README-RUST.md)، ويتم بناؤه تلقائياً عبر GitHub Actions في `.github/workflows/build-windows.yml`.

## المتطلبات للتشغيل المحلي (الواجهة)

- **Node.js** بإصدار 20 أو أحدث (22 موصى به).
- **npm**.

## التشغيل المحلي

1. ثبّت الاعتماديات:

   ```sh
   npm ci
   ```

2. شغّل بيئة التطوير:

   ```sh
   npm run dev
   ```

3. لفحص TypeScript:

   ```sh
   npx tsc --noEmit
   ```
