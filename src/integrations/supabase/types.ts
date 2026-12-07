export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      api_keys: {
        Row: {
          created_at: string
          id: string
          key_hash: string
          last_used_at: string | null
          name: string
          prefix: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          key_hash: string
          last_used_at?: string | null
          name?: string
          prefix: string
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          key_hash?: string
          last_used_at?: string | null
          name?: string
          prefix?: string
          user_id?: string
        }
        Relationships: []
      }
      assignments: {
        Row: {
          assign_date: string
          created_at: string
          id: string
          lead_id: string
          sender_id: string | null
          sent: boolean
          sent_at: string | null
          user_id: string
        }
        Insert: {
          assign_date?: string
          created_at?: string
          id?: string
          lead_id: string
          sender_id?: string | null
          sent?: boolean
          sent_at?: string | null
          user_id?: string
        }
        Update: {
          assign_date?: string
          created_at?: string
          id?: string
          lead_id?: string
          sender_id?: string | null
          sent?: boolean
          sent_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assignments_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: true
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assignments_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "senders"
            referencedColumns: ["id"]
          },
        ]
      }
      bot_status: {
        Row: {
          greeted_today: number
          last_error: string | null
          last_error_at: string | null
          note: string | null
          phone: string | null
          qr_image: string | null
          seen_at: string
          sender_ok: boolean | null
          session: string
          started_at: string | null
          state: string
          user_id: string
        }
        Insert: {
          greeted_today?: number
          last_error?: string | null
          last_error_at?: string | null
          note?: string | null
          phone?: string | null
          qr_image?: string | null
          seen_at?: string
          sender_ok?: boolean | null
          session?: string
          started_at?: string | null
          state?: string
          user_id?: string
        }
        Update: {
          greeted_today?: number
          last_error?: string | null
          last_error_at?: string | null
          note?: string | null
          phone?: string | null
          qr_image?: string | null
          seen_at?: string
          sender_ok?: boolean | null
          session?: string
          started_at?: string | null
          state?: string
          user_id?: string
        }
        Relationships: []
      }
      categories: {
        Row: {
          active: boolean
          created_at: string
          id: string
          name: string
          user_id: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          name: string
          user_id?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          name?: string
          user_id?: string
        }
        Relationships: []
      }
      leads: {
        Row: {
          city: string | null
          last_in_at: string | null
          last_in_kind: string | null
          last_in_text: string | null
          last_msg_at: string | null
          last_msg_author: string | null
          manager_phone: string | null
          manager_phone_at: string | null
          followed_up_at: string | null
          last_out_at: string | null
          replied_at: string | null
          reply_pending_at: string | null
          step: number
          category_id: string | null
          country: string | null
          created_at: string
          greeted_at: string | null
          id: string
          instagram: string | null
          message: string | null
          name: string | null
          no_whatsapp: boolean
          note: string | null
          phone: string
          status: Database["public"]["Enums"]["lead_status"]
          user_id: string
        }
        Insert: {
          city?: string | null
          last_in_at?: string | null
          last_in_kind?: string | null
          last_in_text?: string | null
          last_msg_at?: string | null
          last_msg_author?: string | null
          manager_phone?: string | null
          manager_phone_at?: string | null
          followed_up_at?: string | null
          last_out_at?: string | null
          replied_at?: string | null
          reply_pending_at?: string | null
          step?: number
          category_id?: string | null
          country?: string | null
          created_at?: string
          greeted_at?: string | null
          id?: string
          instagram?: string | null
          message?: string | null
          name?: string | null
          no_whatsapp?: boolean
          note?: string | null
          phone: string
          status?: Database["public"]["Enums"]["lead_status"]
          user_id?: string
        }
        Update: {
          city?: string | null
          last_in_at?: string | null
          last_in_kind?: string | null
          last_in_text?: string | null
          last_msg_at?: string | null
          last_msg_author?: string | null
          manager_phone?: string | null
          manager_phone_at?: string | null
          followed_up_at?: string | null
          last_out_at?: string | null
          replied_at?: string | null
          reply_pending_at?: string | null
          step?: number
          category_id?: string | null
          country?: string | null
          created_at?: string
          greeted_at?: string | null
          id?: string
          instagram?: string | null
          message?: string | null
          name?: string | null
          no_whatsapp?: boolean
          note?: string | null
          phone?: string
          status?: Database["public"]["Enums"]["lead_status"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "leads_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          author: string
          auto: boolean
          body: string
          chat_phone: string
          created_at: string
          id: string
          kind: string
          lead_id: string
          sender_id: string | null
          sent_at: string
          user_id: string
          wa_id: string
        }
        Insert: {
          author: string
          auto?: boolean
          body?: string
          chat_phone: string
          created_at?: string
          id?: string
          kind?: string
          lead_id: string
          sender_id?: string | null
          sent_at?: string
          user_id?: string
          wa_id: string
        }
        Update: {
          author?: string
          auto?: boolean
          body?: string
          chat_phone?: string
          created_at?: string
          id?: string
          kind?: string
          lead_id?: string
          sender_id?: string | null
          sent_at?: string
          user_id?: string
          wa_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "senders"
            referencedColumns: ["id"]
          },
        ]
      }
      outbox: {
        Row: {
          body: string
          chat_phone: string
          created_at: string
          error: string | null
          id: string
          lead_id: string
          sender_id: string | null
          sent_at: string | null
          status: string
          user_id: string
          wa_id: string | null
        }
        Insert: {
          body: string
          chat_phone: string
          created_at?: string
          error?: string | null
          id?: string
          lead_id: string
          sender_id?: string | null
          sent_at?: string | null
          status?: string
          user_id?: string
          wa_id?: string | null
        }
        Update: {
          body?: string
          chat_phone?: string
          created_at?: string
          error?: string | null
          id?: string
          lead_id?: string
          sender_id?: string | null
          sent_at?: string | null
          status?: string
          user_id?: string
          wa_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "outbox_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outbox_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "senders"
            referencedColumns: ["id"]
          },
        ]
      }
      senders: {
        Row: {
          active: boolean
          created_at: string
          daily_limit: number
          id: string
          label: string | null
          phone: string
          user_id: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          daily_limit?: number
          id?: string
          label?: string | null
          phone: string
          user_id?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          daily_limit?: number
          id?: string
          label?: string | null
          phone?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      api_get: {
        Args: { p_key: string; p_resource: string; p_params?: Json }
        Returns: Json
      }
      category_stats: { Args: never; Returns: Json }
      distribute_leads: { Args: { p_today?: string }; Returns: number }
      forecast_leads: { Args: { p_today: string; p_date: string }; Returns: Json }
    }
    Enums: {
      lead_status:
        | "new"
        | "assigned"
        | "contacted"
        | "replied"
        | "interested"
        | "not_interested"
        | "follow_up"
        | "closed"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      lead_status: [
        "new",
        "assigned",
        "contacted",
        "replied",
        "interested",
        "not_interested",
        "follow_up",
        "closed",
      ],
    },
  },
} as const
