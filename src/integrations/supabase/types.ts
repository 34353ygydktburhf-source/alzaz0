export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18";
  };
  public: {
    Tables: {
      categories: {
        Row: {
          created_at: string;
          id: string;
          name: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          name: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          name?: string;
        };
        Relationships: [];
      };
      customer_payments: {
        Row: {
          amount: number;
          created_at: string;
          customer_id: string;
          id: string;
          method: Database["public"]["Enums"]["payment_method"];
          note: string;
          payment_no: number;
          received_by: string;
          shift_id: string | null;
        };
        Insert: {
          amount: number;
          created_at?: string;
          customer_id: string;
          id?: string;
          method: Database["public"]["Enums"]["payment_method"];
          note?: string;
          payment_no?: never;
          received_by: string;
          shift_id?: string | null;
        };
        Update: {
          amount?: number;
          created_at?: string;
          customer_id?: string;
          id?: string;
          method?: Database["public"]["Enums"]["payment_method"];
          note?: string;
          payment_no?: never;
          received_by?: string;
          shift_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "customer_payments_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_payments_received_by_fkey";
            columns: ["received_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_payments_shift_id_fkey";
            columns: ["shift_id"];
            isOneToOne: false;
            referencedRelation: "pos_shifts";
            referencedColumns: ["id"];
          },
        ];
      };
      customers: {
        Row: {
          address: string;
          created_at: string;
          created_by: string | null;
          id: string;
          name: string;
          notes: string;
          phone: string | null;
        };
        Insert: {
          address?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          name: string;
          notes?: string;
          phone?: string | null;
        };
        Update: {
          address?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          name?: string;
          notes?: string;
          phone?: string | null;
        };
        Relationships: [];
      };
      held_sales: {
        Row: {
          created_at: string;
          customer_id: string | null;
          discount_mode: string | null;
          discount_value: number;
          held_by: string;
          held_by_name: string;
          hold_no: number;
          id: string;
          items: Json;
          note: string;
          shift_id: string | null;
          subtotal: number;
        };
        Insert: {
          created_at?: string;
          customer_id?: string | null;
          discount_mode?: string | null;
          discount_value?: number;
          held_by?: string;
          held_by_name?: string;
          hold_no?: never;
          id?: string;
          items: Json;
          note?: string;
          shift_id?: string | null;
          subtotal?: number;
        };
        Update: {
          created_at?: string;
          customer_id?: string | null;
          discount_mode?: string | null;
          discount_value?: number;
          held_by?: string;
          held_by_name?: string;
          hold_no?: never;
          id?: string;
          items?: Json;
          note?: string;
          shift_id?: string | null;
          subtotal?: number;
        };
        Relationships: [
          {
            foreignKeyName: "held_sales_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "held_sales_held_by_fkey";
            columns: ["held_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "held_sales_shift_id_fkey";
            columns: ["shift_id"];
            isOneToOne: false;
            referencedRelation: "pos_shifts";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_movements: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          movement_type: Database["public"]["Enums"]["stock_movement_type"];
          product_id: string;
          quantity: number;
          reason: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          movement_type: Database["public"]["Enums"]["stock_movement_type"];
          product_id: string;
          quantity: number;
          reason?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          movement_type?: Database["public"]["Enums"]["stock_movement_type"];
          product_id?: string;
          quantity?: number;
          reason?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_movements_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      pos_shifts: {
        Row: {
          cashier_id: string;
          closed_at: string | null;
          counted_cash: number | null;
          expected_cash: number | null;
          id: string;
          notes: string;
          opened_at: string;
          opening_cash: number;
          status: Database["public"]["Enums"]["shift_status"];
        };
        Insert: {
          cashier_id: string;
          closed_at?: string | null;
          counted_cash?: number | null;
          expected_cash?: number | null;
          id?: string;
          notes?: string;
          opened_at?: string;
          opening_cash?: number;
          status?: Database["public"]["Enums"]["shift_status"];
        };
        Update: {
          cashier_id?: string;
          closed_at?: string | null;
          counted_cash?: number | null;
          expected_cash?: number | null;
          id?: string;
          notes?: string;
          opened_at?: string;
          opening_cash?: number;
          status?: Database["public"]["Enums"]["shift_status"];
        };
        Relationships: [
          {
            foreignKeyName: "pos_shifts_cashier_id_fkey";
            columns: ["cashier_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      products: {
        Row: {
          barcode: string | null;
          category_id: string | null;
          cost: number;
          created_at: string;
          id: string;
          is_active: boolean;
          min_stock: number;
          name: string;
          price: number;
          stock: number;
          unit: string;
          updated_at: string;
        };
        Insert: {
          barcode?: string | null;
          category_id?: string | null;
          cost?: number;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          min_stock?: number;
          name: string;
          price?: number;
          stock?: number;
          unit?: string;
          updated_at?: string;
        };
        Update: {
          barcode?: string | null;
          category_id?: string | null;
          cost?: number;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          min_stock?: number;
          name?: string;
          price?: number;
          stock?: number;
          unit?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "products_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          created_at: string;
          full_name: string;
          id: string;
          phone: string | null;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          full_name?: string;
          id: string;
          phone?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          full_name?: string;
          id?: string;
          phone?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      purchase_invoices: {
        Row: {
          created_at: string;
          created_by: string;
          id: string;
          invoice_date: string;
          notes: string;
          purchase_no: number;
          supplier_id: string;
          supplier_ref: string;
          total: number;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          id?: string;
          invoice_date?: string;
          notes?: string;
          purchase_no?: never;
          supplier_id: string;
          supplier_ref?: string;
          total?: number;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          id?: string;
          invoice_date?: string;
          notes?: string;
          purchase_no?: never;
          supplier_id?: string;
          supplier_ref?: string;
          total?: number;
        };
        Relationships: [
          {
            foreignKeyName: "purchase_invoices_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_invoices_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
        ];
      };
      purchase_items: {
        Row: {
          id: string;
          line_total: number;
          product_id: string | null;
          product_name: string;
          purchase_id: string;
          quantity: number;
          unit: string;
          unit_cost: number;
        };
        Insert: {
          id?: string;
          line_total: number;
          product_id?: string | null;
          product_name: string;
          purchase_id: string;
          quantity: number;
          unit?: string;
          unit_cost: number;
        };
        Update: {
          id?: string;
          line_total?: number;
          product_id?: string | null;
          product_name?: string;
          purchase_id?: string;
          quantity?: number;
          unit?: string;
          unit_cost?: number;
        };
        Relationships: [
          {
            foreignKeyName: "purchase_items_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_items_purchase_id_fkey";
            columns: ["purchase_id"];
            isOneToOne: false;
            referencedRelation: "purchase_invoices";
            referencedColumns: ["id"];
          },
        ];
      };
      sale_items: {
        Row: {
          id: string;
          line_total: number;
          product_id: string | null;
          product_name: string;
          quantity: number;
          sale_id: string;
          unit: string;
          unit_price: number;
          unit_cost: number | null;
        };
        Insert: {
          id?: string;
          line_total: number;
          product_id?: string | null;
          product_name: string;
          quantity: number;
          sale_id: string;
          unit?: string;
          unit_price: number;
          unit_cost?: number | null;
        };
        Update: {
          id?: string;
          line_total?: number;
          product_id?: string | null;
          product_name?: string;
          quantity?: number;
          sale_id?: string;
          unit?: string;
          unit_price?: number;
          unit_cost?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "sale_items_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sale_items_sale_id_fkey";
            columns: ["sale_id"];
            isOneToOne: false;
            referencedRelation: "sales";
            referencedColumns: ["id"];
          },
        ];
      };
      sale_return_items: {
        Row: {
          id: string;
          product_id: string | null;
          product_name: string;
          quantity: number;
          refund_amount: number;
          return_id: string;
          sale_item_id: string;
          unit: string;
          unit_price: number;
        };
        Insert: {
          id?: string;
          product_id?: string | null;
          product_name: string;
          quantity: number;
          refund_amount: number;
          return_id: string;
          sale_item_id: string;
          unit?: string;
          unit_price: number;
        };
        Update: {
          id?: string;
          product_id?: string | null;
          product_name?: string;
          quantity?: number;
          refund_amount?: number;
          return_id?: string;
          sale_item_id?: string;
          unit?: string;
          unit_price?: number;
        };
        Relationships: [
          {
            foreignKeyName: "sale_return_items_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sale_return_items_return_id_fkey";
            columns: ["return_id"];
            isOneToOne: false;
            referencedRelation: "sale_returns";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sale_return_items_sale_item_id_fkey";
            columns: ["sale_item_id"];
            isOneToOne: false;
            referencedRelation: "sale_items";
            referencedColumns: ["id"];
          },
        ];
      };
      sale_returns: {
        Row: {
          cashier_id: string;
          created_at: string;
          id: string;
          invoice_no: number | null;
          reason: string;
          refund_method: Database["public"]["Enums"]["payment_method"];
          return_no: number;
          sale_id: string;
          shift_id: string;
          total: number;
        };
        Insert: {
          cashier_id: string;
          created_at?: string;
          id?: string;
          invoice_no?: number | null;
          reason?: string;
          refund_method: Database["public"]["Enums"]["payment_method"];
          return_no?: never;
          sale_id: string;
          shift_id: string;
          total: number;
        };
        Update: {
          cashier_id?: string;
          created_at?: string;
          id?: string;
          invoice_no?: number | null;
          reason?: string;
          refund_method?: Database["public"]["Enums"]["payment_method"];
          return_no?: never;
          sale_id?: string;
          shift_id?: string;
          total?: number;
        };
        Relationships: [
          {
            foreignKeyName: "sale_returns_cashier_id_fkey";
            columns: ["cashier_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sale_returns_sale_id_fkey";
            columns: ["sale_id"];
            isOneToOne: false;
            referencedRelation: "sales";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sale_returns_shift_id_fkey";
            columns: ["shift_id"];
            isOneToOne: false;
            referencedRelation: "pos_shifts";
            referencedColumns: ["id"];
          },
        ];
      };
      sales: {
        Row: {
          cashier_id: string;
          change_amount: number;
          created_at: string;
          customer_id: string | null;
          discount: number;
          id: string;
          invoice_no: number;
          paid_amount: number;
          payment_method: Database["public"]["Enums"]["payment_method"];
          shift_id: string;
          subtotal: number;
          total: number;
        };
        Insert: {
          cashier_id: string;
          change_amount?: number;
          created_at?: string;
          customer_id?: string | null;
          discount?: number;
          id?: string;
          invoice_no?: never;
          paid_amount?: number;
          payment_method: Database["public"]["Enums"]["payment_method"];
          shift_id: string;
          subtotal?: number;
          total?: number;
        };
        Update: {
          cashier_id?: string;
          change_amount?: number;
          created_at?: string;
          customer_id?: string | null;
          discount?: number;
          id?: string;
          invoice_no?: never;
          paid_amount?: number;
          payment_method?: Database["public"]["Enums"]["payment_method"];
          shift_id?: string;
          subtotal?: number;
          total?: number;
        };
        Relationships: [
          {
            foreignKeyName: "sales_cashier_id_fkey";
            columns: ["cashier_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sales_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sales_shift_id_fkey";
            columns: ["shift_id"];
            isOneToOne: false;
            referencedRelation: "pos_shifts";
            referencedColumns: ["id"];
          },
        ];
      };
      store_settings: {
        Row: {
          cashier_max_discount_percent: number;
          id: boolean;
          updated_at: string;
        };
        Insert: {
          cashier_max_discount_percent?: number;
          id?: boolean;
          updated_at?: string;
        };
        Update: {
          cashier_max_discount_percent?: number;
          id?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      supplier_payments: {
        Row: {
          amount: number;
          created_at: string;
          id: string;
          method: Database["public"]["Enums"]["payment_method"];
          note: string;
          paid_by: string;
          payment_no: number;
          purchase_id: string | null;
          supplier_id: string;
        };
        Insert: {
          amount: number;
          created_at?: string;
          id?: string;
          method: Database["public"]["Enums"]["payment_method"];
          note?: string;
          paid_by: string;
          payment_no?: never;
          purchase_id?: string | null;
          supplier_id: string;
        };
        Update: {
          amount?: number;
          created_at?: string;
          id?: string;
          method?: Database["public"]["Enums"]["payment_method"];
          note?: string;
          paid_by?: string;
          payment_no?: never;
          purchase_id?: string | null;
          supplier_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "supplier_payments_paid_by_fkey";
            columns: ["paid_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_payments_purchase_id_fkey";
            columns: ["purchase_id"];
            isOneToOne: false;
            referencedRelation: "purchase_invoices";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_payments_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
        ];
      };
      suppliers: {
        Row: {
          company: string;
          created_at: string;
          id: string;
          is_active: boolean;
          name: string;
          notes: string;
          phone: string | null;
          updated_at: string;
        };
        Insert: {
          company?: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name: string;
          notes?: string;
          phone?: string | null;
          updated_at?: string;
        };
        Update: {
          company?: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name?: string;
          notes?: string;
          phone?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      user_roles: {
        Row: {
          created_at: string;
          id: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          role?: Database["public"]["Enums"]["app_role"];
          user_id?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      close_shift: {
        Args: { p_counted_cash: number; p_notes?: string };
        Returns: Json;
      };
      collect_customer_payment: {
        Args: {
          p_amount: number;
          p_customer_id: string;
          p_method: Database["public"]["Enums"]["payment_method"];
          p_note?: string;
        };
        Returns: Json;
      };
      complete_sale: {
        Args: {
          p_customer_id?: string;
          p_discount: number;
          p_items: Json;
          p_paid: number;
          p_payment_method: Database["public"]["Enums"]["payment_method"];
        };
        Returns: Json;
      };
      create_purchase: {
        Args: {
          p_invoice_date?: string;
          p_items: Json;
          p_method?: Database["public"]["Enums"]["payment_method"];
          p_notes?: string;
          p_paid?: number;
          p_supplier_id: string;
          p_supplier_ref?: string;
        };
        Returns: Json;
      };
      create_return: {
        Args: { p_items: Json; p_reason?: string; p_sale_id: string };
        Returns: Json;
      };
      customer_activity: { Args: { p_customer_id: string }; Returns: Json };
      customer_balance: { Args: { p_customer_id: string }; Returns: number };
      customer_summaries: {
        Args: never;
        Returns: {
          balance: number;
          customer_id: string;
          last_purchase_at: string;
          purchases_count: number;
          purchases_total: number;
        }[];
      };
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"];
          _user_id: string;
        };
        Returns: boolean;
      };
      invoice_details: { Args: { p_invoice_no: number }; Returns: Json };
      is_staff: { Args: { _user_id: string }; Returns: boolean };
      open_shift: {
        Args: { p_opening_cash: number };
        Returns: {
          cashier_id: string;
          closed_at: string | null;
          counted_cash: number | null;
          expected_cash: number | null;
          id: string;
          notes: string;
          opened_at: string;
          opening_cash: number;
          status: Database["public"]["Enums"]["shift_status"];
        };
        SetofOptions: {
          from: "*";
          to: "pos_shifts";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      record_supplier_payment: {
        Args: {
          p_amount: number;
          p_method: Database["public"]["Enums"]["payment_method"];
          p_note?: string;
          p_supplier_id: string;
        };
        Returns: Json;
      };
      shift_expected_cash: { Args: { p_shift_id: string }; Returns: number };
      supplier_balance: { Args: { p_supplier_id: string }; Returns: number };
      supplier_summaries: {
        Args: never;
        Returns: {
          balance: number;
          last_purchase_at: string;
          paid_total: number;
          purchases_count: number;
          purchases_total: number;
          supplier_id: string;
        }[];
      };
    };
    Enums: {
      app_role: "admin" | "manager" | "cashier";
      payment_method: "cash" | "card" | "wallet" | "credit";
      shift_status: "open" | "closed";
      stock_movement_type: "in" | "out" | "adjust";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "manager", "cashier"],
      payment_method: ["cash", "card", "wallet", "credit"],
      shift_status: ["open", "closed"],
      stock_movement_type: ["in", "out", "adjust"],
    },
  },
} as const;
