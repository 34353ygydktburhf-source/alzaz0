import { Link, createFileRoute } from "@tanstack/react-router";
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  Cpu,
  Laptop,
  Layers,
  Lock,
  MonitorDown,
  PackageCheck,
  Receipt,
  ScanBarcode,
  ScanSearch,
  ShieldCheck,
  Sparkles,
  Users,
  Wallet,
  Warehouse,
} from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { assetUrl, isDesktopApp } from "@/lib/desktop-bridge";
import { APP_NAME, pageMeta } from "@/lib/seo";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: pageMeta(
      "تطبيق LIV Cashier — نظام الكاشير وإدارة المتجر الذكي",
      "تطبيق متكامل لنقاط البيع، دفعات المخزن، التقارير المالية، وإدارة الورديات والخزنة — جاهز للتحويل لتطبيق Windows.",
    ),
  }),
  component: Index,
});

const APP_MODULES = [
  {
    icon: ScanBarcode,
    title: "نقطة البيع السريعة (POS)",
    text: "دعم قارئ الباركود، بيع الوزن بالكيلو، الفواتير المعلقة، وتعدد طرق الدفع (نقدي، بطاقة، فودافون كاش، إنستا باي، آجل) مع اختصارات F3–F9.",
  },
  {
    icon: Warehouse,
    title: "فصل المخزن عن المعروض",
    text: "تحكم مستقل بكمية العرض على الأرفف وكمية المخزن الخلفي، مع تنبيه ذكي وتوجيه للتحويل أو التوريد قبل إتمام الفاتورة.",
  },
  {
    icon: Receipt,
    title: "الفواتير والمرتجعات والدرج",
    text: "طباعة حرارية احترافية 80mm، متابعة الورديات وحركة الدرج النقدي، وإدارة المرتجعات مع تحديث فوري للمخزون.",
  },
  {
    icon: Users,
    title: "العملاء والموردون والآجل",
    text: "سجل مشتريات العملاء وتحصيل المديونيات، وفواتير الشراء والتوريد ومستحقات الموردين من شاشة واحدة.",
  },
  {
    icon: BarChart3,
    title: "التقارير المالية والأرباح",
    text: "تحليل صافي الربح، هوامش الربحية، المصروفات، وأداء الكاشير خلال أي فترة زمنية بالرسوم البيانية.",
  },
  {
    icon: ShieldCheck,
    title: "الصلاحيات والأمان",
    text: "مصفوفة صلاحيات دقيقة (مدير، مشرف، كاشير) مع سقف خصم قابل للتخصيص وسجل تدقيق شامل.",
  },
];

const ORB_DEMO_STATES: Array<{ state: string; label: string; hint: string }> = [
  { state: "idle", label: "استعداد", hint: "جاهز لاستقبال أوامر البحث والحسابات فوراً" },
  { state: "listening", label: "العدسة / التعليم", hint: "يفحص العناصر أو يشرح الأزرار للمبتدئين" },
  {
    state: "thinking",
    label: "تحليل البيانات",
    hint: "يقرأ المخزون والمبيعات ويجهز الرسوم البيانية",
  },
  {
    state: "responding",
    label: "عرض النتيجة",
    hint: "يقدم بطاقات منتجات أو تقارير مخصصة لصلاحيتك",
  },
];

function Index() {
  const [demoOrbState, setDemoOrbState] = useState<string>("idle");
  const [demoCart, setDemoCart] = useState<Array<{ name: string; price: number; qty: number }>>([
    { name: "قهوة تركي سادة 250جم", price: 150, qty: 2 },
    { name: "شاي أخضر فاخر", price: 80, qty: 1 },
  ]);

  const addDemoItem = (name: string, price: number) => {
    setDemoCart((prev) => {
      const found = prev.find((i) => i.name === name);
      if (found) return prev.map((i) => (i.name === name ? { ...i, qty: i.qty + 1 } : i));
      return [...prev, { name, price, qty: 1 }];
    });
  };
  const demoTotal = demoCart.reduce((s, i) => s + i.price * i.qty, 0);

  const activeOrbMeta =
    ORB_DEMO_STATES.find((s) => s.state === demoOrbState) ?? ORB_DEMO_STATES[0]!;

  return (
    <div className="min-h-svh bg-background text-foreground selection:bg-primary/20">
      {/* App Showcase Header */}
      <header className="sticky top-0 z-30 border-b border-border/70 bg-background/85 backdrop-blur-md">
        <div className="page-container flex h-header items-center justify-between py-0 gap-3">
          <div className="flex items-center gap-2.5">
            <img
              src={assetUrl("livcashier-icon.png")}
              alt={APP_NAME}
              className="size-10 rounded-xl object-contain"
            />
            <div className="flex flex-col leading-tight">
              <span dir="ltr" className="text-base font-black tracking-tight">
                {APP_NAME}
              </span>
              <span className="text-[11px] text-muted-foreground font-medium">
                تطبيق إدارة المتاجر ونقاط البيع
              </span>
            </div>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-xs font-bold text-muted-foreground">
            <a href="#liv-ai-showcase" className="hover:text-primary transition-colors">
              الذكاء الاصطناعي
            </a>
            <a href="#modules" className="hover:text-primary transition-colors">
              وحدات التطبيق
            </a>
            <a href="#desktop" className="hover:text-primary transition-colors">
              تطبيق Windows
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <Button variant="secondary" asChild>
              <Link to="/auth">تسجيل الدخول</Link>
            </Button>
            <Button className="hidden sm:inline-flex" asChild>
              <Link to="/dashboard">
                فتح التطبيق
                <ArrowLeft className="size-4" />
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="page-container">
        {/* Hero Section: App Identity + Interactive POS Screen Preview */}
        <section className="py-12 md:py-16 animate-in fade-in slide-in-from-bottom-3 duration-500">
          <div className="grid items-center gap-10 lg:grid-cols-[1.05fr_0.95fr]">
            {/* Right Column (RTL Start): Headline & App Copy */}
            <div className="text-center lg:text-start">
              <div className="inline-flex flex-wrap items-center justify-center lg:justify-start gap-2">
                <Badge
                  variant="outline"
                  className="gap-1.5 border-primary/25 bg-primary-soft px-3 py-1 text-xs font-bold text-primary"
                >
                  <Laptop className="size-3.5" />
                  <span>تطبيق سطح مكتب · Windows Ready</span>
                </Badge>
                <Badge variant="secondary" className="gap-1.5 px-3 py-1 text-xs font-bold">
                  <Sparkles className="size-3.5 text-amber-500" />
                  <span>إدارة متكاملة لنقاط البيع</span>
                </Badge>
              </div>

              <h1 className="mt-5 text-[2rem] font-black leading-tight md:text-[2.85rem]">
                تطبيق{" "}
                <span dir="ltr" className="text-primary">
                  LIV Cashier
                </span>
                <br />
                <span className="bg-gradient-to-l from-primary to-amber-500 bg-clip-text text-transparent">
                  سرعة الكاشير ودقة الإدارة في نافذة واحدة
                </span>
              </h1>

              <p className="mx-auto lg:mx-0 mt-4 max-w-xl text-body text-muted-foreground md:text-base leading-relaxed">
                نظام متكامل صُمم بعقلية تطبيقات سطح المكتب: بيع فوري بالباركود، فصل ذكي بين المعروض
                والمخزن، رقابة كاملة على الدرج والأرباح، ومساعد ذكي يرشد فريقك خطوة بخطوة.
              </p>

              <div className="mt-7 flex flex-wrap justify-center lg:justify-start gap-3">
                <Button size="xl" asChild className="shadow-lg shadow-primary/20">
                  <Link to="/dashboard">
                    تشغيل التطبيق الآن
                    <ArrowLeft />
                  </Link>
                </Button>
                <Button size="xl" variant="outline" asChild>
                  <a href="#liv-ai-showcase">اكتشف المميزات</a>
                </Button>
              </div>

              <div className="mt-8 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {[
                  { icon: Cpu, label: "أداء محلي فوري", sub: "عمل حتى بدون نت" },
                  { icon: Layers, label: "12 وحدة متكاملة", sub: "بيع ومخزون وتقارير" },
                  { icon: PackageCheck, label: "عرض ومخزن", sub: "تحويل وتوريد ذكي" },
                  { icon: Lock, label: "صلاحيات وتدقيق", sub: "حماية كل عملية" },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="rounded-xl border border-border/70 bg-surface/80 p-3 text-start shadow-2xs"
                  >
                    <item.icon className="size-4 text-primary" />
                    <p className="mt-1.5 text-[11px] font-extrabold text-foreground">
                      {item.label}
                    </p>
                    <p className="text-[10px] text-muted-foreground">{item.sub}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Left Column (RTL End): POS Screen Mockup + Corner App Icon */}
            <div className="relative mx-auto w-full max-w-lg lg:max-w-none">
              {/* Floating App Icon in the Corner */}
              <div className="absolute -top-5 -end-3 z-20 flex items-center gap-2 rounded-2xl border border-border bg-card/95 p-2 shadow-xl backdrop-blur">
                <img
                  src={assetUrl("livcashier-icon.png")}
                  alt={APP_NAME}
                  className="size-12 rounded-xl object-contain"
                />
                <div className="ps-2 hidden sm:block">
                  <p dir="ltr" className="text-xs font-black text-foreground">
                    {APP_NAME}
                  </p>
                  <p className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                    متصل وجاهز للعمل
                  </p>
                </div>
              </div>

              {/* Realistic POS Screen Preview Frame */}
              <div className="rounded-3xl border border-border/90 bg-card p-3.5 shadow-2xl">
                {/* Mock Window Title Bar */}
                <div className="flex items-center justify-between border-b border-border/70 pb-2.5 px-1">
                  <div className="flex items-center gap-1.5">
                    <span className="size-2.5 rounded-full bg-red-400/80" />
                    <span className="size-2.5 rounded-full bg-amber-400/80" />
                    <span className="size-2.5 rounded-full bg-emerald-400/80" />
                  </div>
                  <span className="text-[11px] font-bold text-muted-foreground">
                    شاشة نقطة البيع السريع — F9 للدفع
                  </span>
                  <Badge variant="outline" className="text-[10px] py-0 px-2">
                    POS
                  </Badge>
                </div>

                {/* Mock POS Body: Interactive Products + Cart */}
                <div className="mt-3 grid gap-3 sm:grid-cols-[1.15fr_0.85fr]">
                  {/* Sample Product Cards */}
                  <div className="space-y-2">
                    {[
                      { name: "قهوة تركي سادة 250جم", price: 150, display: 5, warehouse: 10 },
                      { name: "شاي أخضر فاخر", price: 80, display: 12, warehouse: 24 },
                      { name: "كابتشينو كلاسيك", price: 65, display: 8, warehouse: 15 },
                    ].map((prod, idx) => (
                      <button
                        key={prod.name}
                        type="button"
                        onClick={() => addDemoItem(prod.name, prod.price)}
                        className={`w-full text-start flex items-center justify-between rounded-xl border p-2.5 text-xs transition-all hover:scale-[1.01] hover:border-primary/60 active:scale-[0.99] cursor-pointer ${
                          idx === 0
                            ? "border-primary/50 bg-primary-soft/20"
                            : "border-border bg-surface-subtle/50"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-foreground truncate">{prod.name}</p>
                          <p className="text-[10px] text-muted-foreground mt-0.5">
                            عرض: <strong className="text-foreground num">{prod.display}</strong> ·
                            مخزن: <strong className="text-primary num">{prod.warehouse}</strong>
                          </p>
                        </div>
                        <span className="shrink-0 font-black text-primary num">
                          {prod.price} ج.م
                        </span>
                      </button>
                    ))}
                  </div>

                  {/* Sample Cart Panel */}
                  <div className="flex flex-col justify-between rounded-2xl border border-border bg-surface-subtle/40 p-3 space-y-3">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-bold text-muted-foreground">
                        <span>الفاتورة الحالية</span>
                        <span className="text-primary num">
                          {demoCart.reduce((s, i) => s + i.qty, 0)} أصناف
                        </span>
                      </div>
                      <div className="space-y-1.5 text-[11px] max-h-24 overflow-y-auto">
                        {demoCart.map((item) => (
                          <div key={item.name} className="flex justify-between gap-1">
                            <span className="truncate font-semibold">
                              {item.name.split(" ").slice(0, 2).join(" ")} × {item.qty}
                            </span>
                            <span className="num font-bold shrink-0">
                              {item.price * item.qty} ج.م
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="border-t border-border pt-2 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold">الإجمالي</span>
                        <span className="text-sm font-black text-primary num">
                          {demoTotal.toFixed(2)} ج.م
                        </span>
                      </div>
                      <Link
                        to="/pos"
                        className="block rounded-lg bg-emerald-600 hover:bg-emerald-700 transition-colors py-1.5 text-center text-[11px] font-black text-white"
                      >
                        إتمام عملية الدفع (F9)
                      </Link>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Central Enlarged LIV AI Showcase */}
        <section
          id="liv-ai-showcase"
          className="relative mx-auto my-8 overflow-hidden rounded-3xl border border-border bg-surface/90 p-6 shadow-sm md:p-10"
        >
          <div className="grid items-center gap-8 lg:grid-cols-[1fr_auto_1fr]">
            {/* Left Column: Core AI Capabilities */}
            <div className="space-y-4 order-2 lg:order-1">
              <div className="rounded-2xl border border-border/70 bg-background/80 p-4">
                <div className="flex items-center gap-2 text-sm font-extrabold text-foreground">
                  <Sparkles className="size-4 text-primary" />
                  <span>محادثة ذكية ورسوم بيانية فورية</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  اسأل عن مبيعات اليوم، صافي الأرباح، النواقص، أو ابحث عن أي منتج أو فاتورة أو عميل
                  بالعربية مع حسابات فورية دقيقة.
                </p>
              </div>

              <div className="rounded-2xl border border-border/70 bg-background/80 p-4">
                <div className="flex items-center gap-2 text-sm font-extrabold text-foreground">
                  <ScanSearch className="size-4 text-primary" />
                  <span>العدسة الذكية (LIV Lens)</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  مرّر على أي منتج أو فاتورة أو عميل أو مؤشر لتظهر لك بطاقة تحليل مخصصة مع خيار إخفاء
                  التكلفة للخصوصية أمام العملاء.
                </p>
              </div>
            </div>

            {/* Center Column: Clean static core summary (AI Orb removed for zero overhead) */}
            <div className="flex flex-col items-center justify-center text-center order-1 lg:order-2 rounded-2xl border border-border bg-card p-6 shadow-sm">
              <Badge
                variant="outline"
                className="mb-3 border-primary/30 bg-primary-soft text-primary text-[11px] font-bold"
              >
                نظام نقاط البيع والمحاسبة
              </Badge>
              <p className="text-lg font-black text-foreground">LIV Cashier</p>
              <p className="mt-2 text-xs text-muted-foreground max-w-[240px]">
                إدارة سريعة للمبيعات، دفعات المخزن، المرتجعات، الخزنة والورديات بدون تعقيد أو
                استهلاك موارد.
              </p>
            </div>

            {/* Right Column: Interactive Guide & RBAC */}
            <div className="space-y-4 order-3">
              <div className="rounded-2xl border border-border/70 bg-background/80 p-4">
                <div className="flex items-center gap-2 text-sm font-extrabold text-foreground">
                  <BookOpen className="size-4 text-amber-500" />
                  <span>الكتاب المرجعي التفاعلي (؟)</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  وضع تعليمي مدمج يضع علامة <strong>؟</strong> على كل زر ونافذة ليشرح للموظفين الجدد
                  وظيفته وتأثيره على المخزون والحسابات.
                </p>
              </div>

              <div className="rounded-2xl border border-border/70 bg-background/80 p-4">
                <div className="flex items-center gap-2 text-sm font-extrabold text-foreground">
                  <Wallet className="size-4 text-emerald-500" />
                  <span>حماية الصلاحيات والتأكيد</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  يلتزم المساعد بصلاحيات كل موظف (كاشير / مشرف / مدير)، ولا ينفذ أي تعديل على
                  الفاتورة إلا بعد تأكيد صريح.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* App Modules Portfolio Grid */}
        <section id="modules" className="py-12">
          <div className="mb-8 text-center">
            <h2 className="text-2xl font-black md:text-3xl">كل ما يحتاجه متجرك داخل تطبيق واحد</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              وحدات مترابطة صُممت للعمل بتناغم تام من لحظة توريد البضاعة حتى إغلاق الوردية والتقارير.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {APP_MODULES.map((m) => (
              <div
                key={m.title}
                className="surface-card p-6 transition-all hover:border-primary/40 hover:shadow-md"
              >
                <span className="flex size-11 items-center justify-center rounded-xl bg-primary-soft text-primary">
                  <m.icon className="size-5" aria-hidden />
                </span>
                <h3 className="mt-4 text-heading">{m.title}</h3>
                <p className="mt-1.5 text-caption leading-relaxed text-muted-foreground">
                  {m.text}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Windows Desktop App Roadmap Section */}
        <section id="desktop" className="pb-16">
          <div className="rounded-3xl border border-primary/20 bg-gradient-to-l from-primary-soft/60 via-surface to-surface p-6 md:p-10 flex flex-col md:flex-row items-center justify-between gap-6">
            <div className="space-y-2 text-center md:text-start max-w-2xl">
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-primary">
                <MonitorDown className="size-4" />
                <span>الخطوة القادمة: تطبيق Windows قابل للتثبيت</span>
              </div>
              <h2 className="text-xl font-black md:text-2xl">
                مبني كبنية تطبيق سطح مكتب منذ اليوم الأول
              </h2>
              <p className="text-xs md:text-sm text-muted-foreground leading-relaxed">
                اختصارات لوحة مفاتيح كاملة (Ctrl+K للبحث الشامل، F3–F9 للكاشير)، حفظ تلقائي للسلة،
                طباعة مباشرة للإيصالات 80mm، واستعداد كامل للتغليف كتطبيق Windows مستقل.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-3 shrink-0">
              <Button size="lg" asChild>
                <Link to="/auth">
                  تسجيل الدخول للمنصة
                  <ArrowLeft className="size-4" />
                </Link>
              </Button>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-border/70 bg-surface/50 py-6">
        <div className="page-container flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <img
              src={assetUrl("livcashier-icon.png")}
              alt={APP_NAME}
              className="size-6 rounded-md object-contain"
            />
            <span className="font-bold text-foreground">{APP_NAME}</span>
            <span>— تطبيق إدارة المتجر ونقطة البيع</span>
          </div>
          <div className="flex items-center gap-4">
            <Link to="/auth" className="hover:text-primary transition-colors font-semibold">
              تسجيل الدخول
            </Link>
            <Link to="/dashboard" className="hover:text-primary transition-colors font-semibold">
              فتح التطبيق
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
