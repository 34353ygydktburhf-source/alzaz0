import { calculateDiscount } from "@/lib/ai/calculator";
import { getLensSettings } from "@/lib/ai/lens-settings";
import type { AiToolExecutionContext, AiToolRegistry } from "@/lib/ai/tool-registry";
import type { AiStructuredPayload } from "@/lib/ai/types";
import { formatMoney } from "@/lib/format";
import { hasRolePermission } from "@/lib/permissions";
import type { SupplierSummary } from "@/lib/sales-data";

export interface LensHandlerResult {
  ok: boolean;
  reply: string;
  source: "local" | "error";
  toolsUsed: string[];
  structured?: AiStructuredPayload;
  errorCode?: string;
}

/**
 * Handles `lens:action:<actionId>:<entityType>:<entityId>` and `lens:inspect:<entityType>:<entityId>`
 * with distinct, entity-specific and action-specific analytics.
 */
export async function handleLensCommand(
  text: string,
  registry: AiToolRegistry,
  ctx: AiToolExecutionContext,
): Promise<LensHandlerResult | null> {
  const actionMatch = text.match(/^lens:action:([a-z-]+):([a-z-]+):(.+)$/i);
  const inspectMatch = text.match(/^lens:inspect:([a-z-]+):(.+)$/i);
  if (!actionMatch && !inspectMatch) return null;

  const actionId = actionMatch ? actionMatch[1] : undefined;
  const entityType = actionMatch ? actionMatch[2] : inspectMatch?.[1];
  const entityId = actionMatch ? actionMatch[3] : inspectMatch?.[2];
  if (!entityType || !entityId) return null;

  const settings = getLensSettings();
  const roles = ctx.appContext.staff?.roles ?? [];

  if (actionId === "explain-element") {
    const explanations: Record<string, { title: string; what: string; impact: string }> = {
      product: {
        title: "بطاقة / صف المنتج",
        what: "يعرض اسم الصنف، سعر البيع، والكمية المتاحة في العرض والمخزن.",
        impact:
          "الضغط عليه في الكاشير يضيفه للفاتورة، وفي جدول المنتجات/المخزون يتيح لك تعديل سعره أو رصيده.",
      },
      "product-price": {
        title: "سعر المنتج",
        what: "يعرض السعر الفعلي للبيع (أو السعر بعد الخصم إن وجد عرض نشط).",
        impact: "يُحسب على أساسه إجمالي الفاتورة وهامش الربح في التقارير.",
      },
      "stock-quantity": {
        title: "رصيد المخزون (عرض / مخزن)",
        what: "يوضح الكمية المتاحة في المعروض بالمحل والكمية المحفوظة في المخزن الخلفي.",
        impact:
          "عند البيع يُخصم من المعروض أولاً؛ وإذا نفد يوجهك النظام للتحويل من المخزن أو التوريد.",
      },
      invoice: {
        title: "فاتورة بيع",
        what: "يمثل عملية بيع مكتملة برقم فاتورة وتاريخ وطريقة دفع.",
        impact:
          "تؤثر الفاتورة في إجمالي المبيعات، الدرج النقدي، أرصدة المخزون، ويمكن عمل مرتجع عليها.",
      },
      "invoice-item": {
        title: "بند داخل الفاتورة",
        what: "يمثل صنفاً مباعاً داخل الفاتورة بكميته وسعره.",
        impact: "يدخل في حساب إجمالي الفاتورة ويمكن إرجاعه جزئياً من شاشة المرتجعات.",
      },
      customer: {
        title: "ملف العميل",
        what: "يعرض بيانات العميل، عدد فواتيره، إجمالي مشترياته، والرصيد الآجل المستحق عليه.",
        impact: "أي بيع آجل يزيد رصيد العميل، وتحصيل الدفعات يخفضه ويزيد رصيد الدرج.",
      },
      supplier: {
        title: "ملف المورد",
        what: "يعرض فواتير الشراء والتوريد الخاصة بالمورد والمبالغ المستحقة له.",
        impact: "تسجيل فاتورة شراء يزيد المخزون ويثبت المديونية أو المدفوع للمورد.",
      },
      statistic: {
        title: "مؤشر أداء (KPI)",
        what: "يعرض رقماً فورياً لحالة المتجر (مثل مبيعات اليوم أو صافي الربح أو النواقص).",
        impact: "يتحدث تلقائياً مع كل عملية بيع أو مرتجع أو مصروف جديد.",
      },
      report: {
        title: "تقرير مالي",
        what: "يلخص أداء المتجر والمبيعات والأرباح وتوزيع طرق الدفع خلال فترة محددة.",
        impact: "للقراءة والتحليل واتخاذ القرارات دون تعديل أي بيانات.",
      },
    };
    const info = explanations[entityType] ?? {
      title: "عنصر في النظام",
      what: "عنصر تفاعلي داخل شاشة LIV Cashier.",
      impact: "يمكنك استخدام العدسة لفحص بياناته أو تنفيذ إجراءات سريعة عليه.",
    };
    return {
      ok: true,
      reply: `**شرح ${info.title}:**\n- **ماذا يفعل؟** ${info.what}\n- **التأثير على النظام:** ${info.impact}`,
      source: "local",
      toolsUsed: [],
      structured: {
        kind: "metrics",
        title: info.title,
        metrics: [
          { label: "النوع", value: entityType },
          { label: "المعرف", value: entityId },
        ],
      },
    };
  }

  // 1. Product / Price / Stock entities
  if (
    entityType === "product" ||
    entityType === "product-price" ||
    entityType === "stock-quantity"
  ) {
    const res = await registry.execute("getProductDetails", { productId: entityId }, ctx);
    if (!res.ok || !res.data) {
      return {
        ok: false,
        reply: res.error ?? "المنتج غير موجود.",
        source: "error",
        toolsUsed: ["getProductDetails"],
      };
    }

    const p = res.data as {
      id: string;
      name: string;
      price: number;
      stock: number;
      minStock?: number;
      unit: string;
      cost?: number;
      stockStatusLabel: string;
    };
    const showCost = p.cost !== undefined && !settings.privacyHideCost;
    const marginPercent =
      showCost && p.price > 0 ? Math.round(((p.price - p.cost!) / p.price) * 100) : null;

    if (actionId === "calc-discount" || (entityType === "product-price" && !actionId)) {
      const tiers = [5, 10, 15].map((pct) => {
        const calc = calculateDiscount({ amount: p.price, kind: "percent", value: pct });
        const net = calc.result;
        const profitAfter = showCost ? Math.round((net - p.cost!) * 100) / 100 : null;
        return { pct, net, discountVal: calc.details["discountValue"] ?? 0, profitAfter };
      });
      const summaryLines = tiers
        .map(
          (t) =>
            `- خصم ${t.pct}%: السعر **${formatMoney(t.net)}** (وفر ${formatMoney(t.discountVal)})${
              t.profitAfter !== null ? ` · صافي الربح: ${formatMoney(t.profitAfter)}` : ""
            }`,
        )
        .join("\n");

      return {
        ok: true,
        reply: `**محاكاة شرائح الخصم لـ ${p.name}** (السعر الأساسي: ${formatMoney(p.price)}):\n${summaryLines}`,
        source: "local",
        toolsUsed: ["getProductDetails"],
        ...(settings.showChartsInLens
          ? {
              structured: {
                kind: "chart",
                title: `أسعار ${p.name} بعد الخصم`,
                chartType: "bar",
                points: [
                  { label: "أساسي", value: p.price, formattedValue: formatMoney(p.price) },
                  ...tiers.map((t) => ({
                    label: `خصم ${t.pct}%`,
                    value: t.net,
                    formattedValue: formatMoney(t.net),
                  })),
                ],
                insights: [
                  { label: "السعر الحالي", value: formatMoney(p.price) },
                  ...(marginPercent !== null
                    ? [{ label: "الهامش الحالي", value: `${marginPercent}%` }]
                    : []),
                ],
              },
            }
          : {}),
      };
    }

    if (actionId === "analyze-sales") {
      const bestRes = await registry.execute(
        "getBestSellingProducts",
        { period: "30d", limit: 50 },
        ctx,
      );
      if (!bestRes.ok) {
        return {
          ok: false,
          reply: bestRes.error ?? "غير مصرح بتحليل المبيعات.",
          source: "error",
          toolsUsed: ["getProductDetails", "getBestSellingProducts"],
          ...(bestRes.deniedReason ? { errorCode: bestRes.deniedReason } : {}),
        };
      }
      const items = (
        bestRes.data as { items: Array<{ productId: string; qty: number; revenue: number }> }
      ).items;
      const found = items.find((i) => i.productId === p.id);
      const qtySold = found?.qty ?? 0;
      const revenue = found?.revenue ?? 0;

      return {
        ok: true,
        reply: `**تحليل مبيعات ${p.name} (آخر 30 يوم):**\n- الكمية المباعة: **${qtySold} ${p.unit}**\n- إجمالي الإيراد: **${formatMoney(revenue)}**\n- المخزون المتبقي: **${p.stock} ${p.unit}**`,
        source: "local",
        toolsUsed: ["getProductDetails", "getBestSellingProducts"],
        structured: {
          kind: "metrics",
          title: `أداء مبيعات ${p.name}`,
          metrics: [
            { label: "المباع (30 يوم)", value: `${qtySold} ${p.unit}` },
            { label: "إيراد الصنف", value: formatMoney(revenue) },
            { label: "الرصيد الحالي", value: `${p.stock} ${p.unit}` },
          ],
        },
      };
    }

    if (actionId === "check-reorder" || (entityType === "stock-quantity" && !actionId)) {
      const minStock = p.minStock ?? 5;
      const targetStock = Math.max(minStock * 2, 10);
      const suggestedOrder = Math.max(0, targetStock - p.stock);
      const urgency =
        p.stock === 0 ? "عاجل (نفد)" : p.stock <= minStock ? "تحت الحد الأدنى" : "مستقر";

      return {
        ok: true,
        reply: `**تقييم إعادة الطلب لـ ${p.name}:**\n- الرصيد الحالي: **${p.stock} ${p.unit}** (الحد الأدنى: ${minStock} ${p.unit})\n- الحالة: **${urgency}**\n- الكمية المقترحة للتوريد: **${suggestedOrder} ${p.unit}**`,
        source: "local",
        toolsUsed: ["getProductDetails"],
        structured: {
          kind: "metrics",
          title: `توريد ${p.name}`,
          metrics: [
            { label: "المتوفر", value: `${p.stock} ${p.unit}` },
            { label: "الحد الأدنى", value: `${minStock} ${p.unit}` },
            { label: "المقترح طلبه", value: `${suggestedOrder} ${p.unit}` },
            { label: "الحالة", value: urgency },
          ],
        },
      };
    }

    return {
      ok: true,
      reply: `**${p.name}** — السعر: ${formatMoney(p.price)} | المخزون: ${p.stock} ${p.unit} (${p.stockStatusLabel})${
        showCost ? ` | التكلفة: ${formatMoney(p.cost!)} (هامش ${marginPercent}%)` : ""
      }`,
      source: "local",
      toolsUsed: ["getProductDetails"],
      structured:
        settings.inspectionDepth === "quick"
          ? {
              kind: "metrics",
              title: p.name,
              metrics: [
                { label: "السعر", value: formatMoney(p.price) },
                { label: "المخزون", value: `${p.stock} ${p.unit}` },
              ],
            }
          : { kind: "products", title: p.name, items: [p] },
    };
  }

  // 2. Invoice entities
  if (entityType === "invoice" || entityType === "invoice-item") {
    const invoiceNo = Number(entityId);
    const res = await registry.execute("getInvoiceSummary", { invoiceNo }, ctx);
    if (!res.ok || !res.data) {
      return {
        ok: false,
        reply: res.error ?? "الفاتورة غير موجودة.",
        source: "error",
        toolsUsed: ["getInvoiceSummary"],
      };
    }
    const d = res.data as {
      invoiceNo: number;
      total: number;
      paid: number;
      discount: number;
      itemCount: number;
      paymentMethod: string;
    };

    if (actionId === "check-returns") {
      const prep = await registry.execute("prepareReturn", { invoiceNo }, ctx);
      return {
        ok: true,
        reply: prep.ok
          ? `الفاتورة **#${d.invoiceNo}** مؤهلة للمرتجع (${d.itemCount} أصناف، إجمالي ${formatMoney(d.total)}). يمكنك فتح شاشة المرتجعات لإتمام الاستبدال أو الاسترداد.`
          : `الفاتورة **#${d.invoiceNo}**: إجمالي ${formatMoney(d.total)} (${d.itemCount} صنف). ${prep.error ?? ""}`,
        source: "local",
        toolsUsed: ["getInvoiceSummary", "prepareReturn"],
        structured: { kind: "invoice", ...d },
      };
    }

    return {
      ok: true,
      reply: `فاتورة **#${d.invoiceNo}**: الإجمالي ${formatMoney(d.total)}، المدفوع ${formatMoney(d.paid)}، الخصم ${formatMoney(d.discount)} (${d.itemCount} صنف · ${d.paymentMethod}).`,
      source: "local",
      toolsUsed: ["getInvoiceSummary"],
      structured: { kind: "invoice", ...d },
    };
  }

  // 3. Customer entity
  if (entityType === "customer") {
    const res = await registry.execute("getCustomerDetails", { customerId: entityId }, ctx);
    if (!res.ok || !res.data) {
      return {
        ok: false,
        reply: res.error ?? "العميل غير موجود.",
        source: "error",
        toolsUsed: ["getCustomerDetails"],
      };
    }
    const c = res.data as {
      name: string;
      phone: string | null;
      purchases_count: number;
      total_spent?: number;
      balance: number;
    };
    const avgBasket =
      c.purchases_count > 0 && c.total_spent
        ? Math.round((c.total_spent / c.purchases_count) * 100) / 100
        : 0;

    return {
      ok: true,
      reply: `**ملف العميل: ${c.name}**${c.phone ? ` (${c.phone})` : ""}\n- عدد الفواتير: **${c.purchases_count}**\n- إجمالي المشتريات: **${formatMoney(c.total_spent ?? 0)}**\n- الرصيد الآجل المستحق: **${formatMoney(c.balance)}**`,
      source: "local",
      toolsUsed: ["getCustomerDetails"],
      structured: {
        kind: "metrics",
        title: c.name,
        metrics: [
          { label: "الفواتير", value: String(c.purchases_count) },
          { label: "المشتريات", value: formatMoney(c.total_spent ?? 0) },
          { label: "المتوسط", value: formatMoney(avgBasket) },
          { label: "الرصيد الآجل", value: formatMoney(c.balance) },
        ],
      },
    };
  }

  // 4. Supplier entity
  if (entityType === "supplier") {
    if (!hasRolePermission(roles, "manage_suppliers")) {
      return {
        ok: false,
        reply: "غير مصرح لك بالاطلاع على بيانات الموردين.",
        source: "error",
        toolsUsed: [],
        errorCode: "PERMISSION_DENIED",
      };
    }
    const suppliers = ctx.queryClient.getQueryData<SupplierSummary[]>(["suppliers"]) ?? [];
    const s = suppliers.find((item) => item.id === entityId);
    if (!s) {
      return {
        ok: false,
        reply: "بيانات المورد غير محملة في الصفحة الحالية.",
        source: "error",
        toolsUsed: [],
      };
    }
    return {
      ok: true,
      reply: `**حساب المورد: ${s.name}**\n- إجمالي المشتريات: **${formatMoney(s.purchases_total)}** (${s.purchases_count} فاتورة)\n- الرصيد المستحق للمورد: **${formatMoney(s.balance)}**`,
      source: "local",
      toolsUsed: [],
      structured: {
        kind: "metrics",
        title: s.name,
        metrics: [
          { label: "فواتير التوريد", value: String(s.purchases_count) },
          { label: "إجمالي المشتريات", value: formatMoney(s.purchases_total) },
          { label: "المستحق", value: formatMoney(s.balance) },
        ],
      },
    };
  }

  // 5. Dashboard KPI / Statistic entity
  if (entityType === "statistic") {
    if (entityId.includes("stock") || entityId.includes("inventory")) {
      const lowRes = await registry.execute(
        "getLowStockProducts",
        { includeOutOfStock: true, limit: 8 },
        ctx,
      );
      if (!lowRes.ok || !lowRes.data) {
        return {
          ok: false,
          reply: lowRes.error ?? "تعذر فحص النواقص.",
          source: "error",
          toolsUsed: ["getLowStockProducts"],
        };
      }
      const items = (
        lowRes.data as {
          items: Array<{ id: string; name: string; price: number; stock: number; unit: string }>;
        }
      ).items;
      return {
        ok: true,
        reply: items.length
          ? `**تفسير مؤشر المخزون:** يوجد **${items.length}** أصناف منخفضة أو نافدة تحتاج لإعادة التوريد.`
          : "**مؤشر المخزون ممتاز:** لا توجد نواقص حرجة حالياً.",
        source: "local",
        toolsUsed: ["getLowStockProducts"],
        ...(items.length
          ? { structured: { kind: "products", title: "النواقص الحالية", items } }
          : {}),
      };
    }

    if (entityId.includes("profit") || entityId.includes("net")) {
      const profitRes = await registry.execute("getProfitSummary", { period: "30d" }, ctx);
      if (!profitRes.ok || !profitRes.data) {
        return {
          ok: false,
          reply: profitRes.error ?? "غير مصرح بعرض الأرباح.",
          source: "error",
          toolsUsed: ["getProfitSummary"],
          ...(profitRes.deniedReason ? { errorCode: profitRes.deniedReason } : {}),
        };
      }
      const pData = profitRes.data as { netSales: number; netProfit: number; totalCost: number };
      const margin = pData.netSales > 0 ? Math.round((pData.netProfit / pData.netSales) * 100) : 0;
      return {
        ok: true,
        reply: `**تحليل مؤشر الأرباح (30 يوم):** صافي الربح **${formatMoney(pData.netProfit)}** بهامش ربح **${margin}%** من صافي مبيعات ${formatMoney(pData.netSales)}.`,
        source: "local",
        toolsUsed: ["getProfitSummary"],
        structured: {
          kind: "metrics",
          title: "تحليل صافي الربح",
          metrics: [
            { label: "صافي المبيعات", value: formatMoney(pData.netSales) },
            { label: "التكلفة", value: formatMoney(pData.totalCost) },
            { label: "صافي الربح", value: formatMoney(pData.netProfit) },
            { label: "الهامش", value: `${margin}%` },
          ],
        },
      };
    }

    const dailyRes = await registry.execute("getDailySales", {}, ctx);
    const d = dailyRes.data as { count: number; total: number } | undefined;
    if (!dailyRes.ok || !d) {
      return {
        ok: false,
        reply: dailyRes.error ?? "تعذر قراءة المؤشر.",
        source: "error",
        toolsUsed: ["getDailySales"],
      };
    }
    const avg = d.count > 0 ? Math.round((d.total / d.count) * 100) / 100 : 0;
    return {
      ok: true,
      reply: `**تحليل مبيعات اليوم:** ${d.count} فاتورة بإجمالي **${formatMoney(d.total)}** (متوسط الفاتورة ${formatMoney(avg)}).`,
      source: "local",
      toolsUsed: ["getDailySales"],
      structured: {
        kind: "metrics",
        title: "مؤشر مبيعات اليوم",
        metrics: [
          { label: "عدد الفواتير", value: String(d.count) },
          { label: "الإجمالي", value: formatMoney(d.total) },
          { label: "متوسط الفاتورة", value: formatMoney(avg) },
        ],
      },
    };
  }

  // 6. Report entity
  if (entityType === "report") {
    const summaryRes = await registry.execute("getSalesSummary", { period: "30d" }, ctx);
    if (!summaryRes.ok || !summaryRes.data) {
      return {
        ok: false,
        reply: summaryRes.error ?? "غير مصرح بتلخيص التقارير.",
        source: "error",
        toolsUsed: ["getSalesSummary"],
        ...(summaryRes.deniedReason ? { errorCode: summaryRes.deniedReason } : {}),
      };
    }
    const sData = summaryRes.data as {
      netSales: number;
      invoiceCount: number;
      paymentBreakdown: Array<{ method: string; amount: number }>;
    };
    const channels = sData.paymentBreakdown.filter((c) => c.amount > 0).slice(0, 5);
    return {
      ok: true,
      reply: `**ملخص التقرير (${entityId}):** صافي المبيعات **${formatMoney(sData.netSales)}** عبر **${sData.invoiceCount}** فاتورة خلال آخر 30 يوم.`,
      source: "local",
      toolsUsed: ["getSalesSummary"],
      ...(channels.length && settings.showChartsInLens
        ? {
            structured: {
              kind: "chart",
              title: "توزيع قنوات الدفع (30 يوم)",
              chartType: "bar",
              points: channels.map((c) => ({
                label: c.method,
                value: c.amount,
                formattedValue: formatMoney(c.amount),
              })),
            },
          }
        : {}),
    };
  }

  return null;
}
