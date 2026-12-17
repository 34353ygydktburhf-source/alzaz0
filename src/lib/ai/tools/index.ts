import { AiToolRegistry } from "@/lib/ai/tool-registry";
import { INVOICE_AND_CUSTOMER_TOOLS } from "@/lib/ai/tools/invoice-customer-tools";
import { PRODUCT_TOOLS } from "@/lib/ai/tools/product-tools";
import { SALES_FINANCE_CALC_NAV_ACTION_TOOLS } from "@/lib/ai/tools/sales-finance-calc-tools";

export function createLivAiToolRegistry(): AiToolRegistry {
  const registry = new AiToolRegistry();
  for (const tool of [
    ...PRODUCT_TOOLS,
    ...INVOICE_AND_CUSTOMER_TOOLS,
    ...SALES_FINANCE_CALC_NAV_ACTION_TOOLS,
  ]) {
    registry.register(tool as never);
  }
  return registry;
}

export { INVOICE_AND_CUSTOMER_TOOLS, PRODUCT_TOOLS, SALES_FINANCE_CALC_NAV_ACTION_TOOLS };
