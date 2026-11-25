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
      accommodation_photos: {
        Row: {
          accommodation_id: string | null
          created_at: string | null
          id: string
          url: string
        }
        Insert: {
          accommodation_id?: string | null
          created_at?: string | null
          id?: string
          url: string
        }
        Update: {
          accommodation_id?: string | null
          created_at?: string | null
          id?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "accommodation_photos_accommodation_id_fkey"
            columns: ["accommodation_id"]
            isOneToOne: false
            referencedRelation: "accommodations"
            referencedColumns: ["id"]
          },
        ]
      }
      accommodations: {
        Row: {
          admin_message: string | null
          amenities: string[] | null
          bathrooms: number | null
          contact_email: string | null
          contact_phone: string | null
          created_at: string | null
          currency: string | null
          description: string
          expenses_included: boolean | null
          id: string
          images: string[] | null
          location_city: string
          location_country: string
          moderated_at: string | null
          moderated_by: string | null
          owner_id: string | null
          price: number
          property_type: string
          rental_contract: boolean | null
          rooms: number | null
          security_deposit: number | null
          status: string | null
          title: string
        }
        Insert: {
          admin_message?: string | null
          amenities?: string[] | null
          bathrooms?: number | null
          contact_email?: string | null
          contact_phone?: string | null
          created_at?: string | null
          currency?: string | null
          description: string
          expenses_included?: boolean | null
          id?: string
          images?: string[] | null
          location_city: string
          location_country: string
          moderated_at?: string | null
          moderated_by?: string | null
          owner_id?: string | null
          price: number
          property_type: string
          rental_contract?: boolean | null
          rooms?: number | null
          security_deposit?: number | null
          status?: string | null
          title: string
        }
        Update: {
          admin_message?: string | null
          amenities?: string[] | null
          bathrooms?: number | null
          contact_email?: string | null
          contact_phone?: string | null
          created_at?: string | null
          currency?: string | null
          description?: string
          expenses_included?: boolean | null
          id?: string
          images?: string[] | null
          location_city?: string
          location_country?: string
          moderated_at?: string | null
          moderated_by?: string | null
          owner_id?: string | null
          price?: number
          property_type?: string
          rental_contract?: boolean | null
          rooms?: number | null
          security_deposit?: number | null
          status?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "accommodations_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "accommodations_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      activation_requests: {
        Row: {
          admin_notes: string | null
          business_id: string | null
          created_at: string | null
          email: string | null
          full_name: string | null
          id: string
          reason: string
          status: string | null
          updated_at: string | null
          user_id: string
          whatsapp: string | null
        }
        Insert: {
          admin_notes?: string | null
          business_id?: string | null
          created_at?: string | null
          email?: string | null
          full_name?: string | null
          id?: string
          reason: string
          status?: string | null
          updated_at?: string | null
          user_id: string
          whatsapp?: string | null
        }
        Update: {
          admin_notes?: string | null
          business_id?: string | null
          created_at?: string | null
          email?: string | null
          full_name?: string | null
          id?: string
          reason?: string
          status?: string | null
          updated_at?: string | null
          user_id?: string
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "activation_requests_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activation_requests_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activation_requests_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_account_invitations: {
        Row: {
          ad_account_id: string
          created_at: string
          expires_at: string
          id: string
          invited_by: string
          invitee_user_id: string
          responded_at: string | null
          role: string
          status: string
        }
        Insert: {
          ad_account_id: string
          created_at?: string
          expires_at?: string
          id?: string
          invited_by: string
          invitee_user_id: string
          responded_at?: string | null
          role: string
          status?: string
        }
        Update: {
          ad_account_id?: string
          created_at?: string
          expires_at?: string
          id?: string
          invited_by?: string
          invitee_user_id?: string
          responded_at?: string | null
          role?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "ad_account_invitations_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_account_members: {
        Row: {
          ad_account_id: string
          added_by: string | null
          created_at: string
          role: string
          user_id: string
        }
        Insert: {
          ad_account_id: string
          added_by?: string | null
          created_at?: string
          role: string
          user_id: string
        }
        Update: {
          ad_account_id?: string
          added_by?: string | null
          created_at?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ad_account_members_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_accounts: {
        Row: {
          advertiser_type: string
          business_page_id: string
          contract_ref: string | null
          country_code: string | null
          created_at: string
          created_by: string
          currency: string
          id: string
          invoice_terms_days: number | null
          name: string
          sales_owner_id: string | null
          status: string
          tier: string
          updated_at: string
          verification_level: string
        }
        Insert: {
          advertiser_type: string
          business_page_id: string
          contract_ref?: string | null
          country_code?: string | null
          created_at?: string
          created_by: string
          currency?: string
          id?: string
          invoice_terms_days?: number | null
          name: string
          sales_owner_id?: string | null
          status?: string
          tier?: string
          updated_at?: string
          verification_level?: string
        }
        Update: {
          advertiser_type?: string
          business_page_id?: string
          contract_ref?: string | null
          country_code?: string | null
          created_at?: string
          created_by?: string
          currency?: string
          id?: string
          invoice_terms_days?: number | null
          name?: string
          sales_owner_id?: string | null
          status?: string
          tier?: string
          updated_at?: string
          verification_level?: string
        }
        Relationships: [
          {
            foreignKeyName: "ad_accounts_business_page_id_fkey"
            columns: ["business_page_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_advertiser_verifications: {
        Row: {
          ad_account_id: string
          country_code: string
          created_at: string
          id: string
          legal_name: string
          registration_number: string | null
          requested_level: string
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          submitted_by: string
          website_url: string | null
        }
        Insert: {
          ad_account_id: string
          country_code: string
          created_at?: string
          id?: string
          legal_name: string
          registration_number?: string | null
          requested_level: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          submitted_by: string
          website_url?: string | null
        }
        Update: {
          ad_account_id?: string
          country_code?: string
          created_at?: string
          id?: string
          legal_name?: string
          registration_number?: string | null
          requested_level?: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          submitted_by?: string
          website_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ad_advertiser_verifications_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          actor_kind: string
          ad_account_id: string | null
          created_at: string
          id: number
          metadata: Json
          target_id: string | null
          target_type: string
        }
        Insert: {
          action: string
          actor_id?: string | null
          actor_kind: string
          ad_account_id?: string | null
          created_at?: string
          id?: never
          metadata?: Json
          target_id?: string | null
          target_type: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_kind?: string
          ad_account_id?: string | null
          created_at?: string
          id?: never
          metadata?: Json
          target_id?: string | null
          target_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "ad_audit_logs_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_blocked_domains: {
        Row: {
          added_by: string | null
          created_at: string
          domain: string
          reason: string
        }
        Insert: {
          added_by?: string | null
          created_at?: string
          domain: string
          reason: string
        }
        Update: {
          added_by?: string | null
          created_at?: string
          domain?: string
          reason?: string
        }
        Relationships: []
      }
      ad_campaign_budgets: {
        Row: {
          ad_account_id: string
          campaign_id: string
          currency: string
          reserved_cents: number
          spent_cents: number
          total_budget_cents: number
          updated_at: string
        }
        Insert: {
          ad_account_id: string
          campaign_id: string
          currency: string
          reserved_cents?: number
          spent_cents?: number
          total_budget_cents?: number
          updated_at?: string
        }
        Update: {
          ad_account_id?: string
          campaign_id?: string
          currency?: string
          reserved_cents?: number
          spent_cents?: number
          total_budget_cents?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ad_campaign_budgets_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_campaign_budgets_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: true
            referencedRelation: "ad_campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_campaigns: {
        Row: {
          ad_account_id: string
          approved_at: string | null
          budget_cents: number | null
          budget_type: string | null
          created_at: string
          created_by: string
          currency: string
          end_at: string | null
          id: string
          name: string
          objective: string | null
          policy_flags: Json
          review_note: string | null
          source: string
          start_at: string | null
          status: string
          submitted_at: string | null
          suspended_from_status: string | null
          updated_at: string
          version: number
        }
        Insert: {
          ad_account_id: string
          approved_at?: string | null
          budget_cents?: number | null
          budget_type?: string | null
          created_at?: string
          created_by: string
          currency?: string
          end_at?: string | null
          id?: string
          name: string
          objective?: string | null
          policy_flags?: Json
          review_note?: string | null
          source?: string
          start_at?: string | null
          status?: string
          submitted_at?: string | null
          suspended_from_status?: string | null
          updated_at?: string
          version?: number
        }
        Update: {
          ad_account_id?: string
          approved_at?: string | null
          budget_cents?: number | null
          budget_type?: string | null
          created_at?: string
          created_by?: string
          currency?: string
          end_at?: string | null
          id?: string
          name?: string
          objective?: string | null
          policy_flags?: Json
          review_note?: string | null
          source?: string
          start_at?: string | null
          status?: string
          submitted_at?: string | null
          suspended_from_status?: string | null
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "ad_campaigns_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_context_categories: {
        Row: {
          active: boolean
          code: string
          high_risk: boolean
          label: string
          panfilo_eligible: boolean
          policy_reviewed_at: string
        }
        Insert: {
          active?: boolean
          code: string
          high_risk?: boolean
          label: string
          panfilo_eligible?: boolean
          policy_reviewed_at?: string
        }
        Update: {
          active?: boolean
          code?: string
          high_risk?: boolean
          label?: string
          panfilo_eligible?: boolean
          policy_reviewed_at?: string
        }
        Relationships: []
      }
      ad_creatives: {
        Row: {
          ad_account_id: string
          created_at: string
          created_by: string
          cta: string
          destination_host: string
          destination_url: string
          format: string
          headline: string
          id: string
          media_asset_id: string | null
          name: string
          policy_flags: Json
          primary_text: string | null
          review_note: string | null
          review_status: string
          updated_at: string
        }
        Insert: {
          ad_account_id: string
          created_at?: string
          created_by: string
          cta: string
          destination_host: string
          destination_url: string
          format?: string
          headline: string
          id?: string
          media_asset_id?: string | null
          name: string
          policy_flags?: Json
          primary_text?: string | null
          review_note?: string | null
          review_status?: string
          updated_at?: string
        }
        Update: {
          ad_account_id?: string
          created_at?: string
          created_by?: string
          cta?: string
          destination_host?: string
          destination_url?: string
          format?: string
          headline?: string
          id?: string
          media_asset_id?: string | null
          name?: string
          policy_flags?: Json
          primary_text?: string | null
          review_note?: string | null
          review_status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ad_creatives_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_creatives_media_asset_id_fkey"
            columns: ["media_asset_id"]
            isOneToOne: false
            referencedRelation: "ad_media_assets"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_daily_metrics: {
        Row: {
          ad_account_id: string
          campaign_id: string
          clicks: number
          conversions: number
          day: string
          impressions: number
          invalid_events: number
          placement: string
          spend_cents: number
          updated_at: string
          video_completions: number
          viewable_impressions: number
        }
        Insert: {
          ad_account_id: string
          campaign_id: string
          clicks?: number
          conversions?: number
          day: string
          impressions?: number
          invalid_events?: number
          placement: string
          spend_cents?: number
          updated_at?: string
          video_completions?: number
          viewable_impressions?: number
        }
        Update: {
          ad_account_id?: string
          campaign_id?: string
          clicks?: number
          conversions?: number
          day?: string
          impressions?: number
          invalid_events?: number
          placement?: string
          spend_cents?: number
          updated_at?: string
          video_completions?: number
          viewable_impressions?: number
        }
        Relationships: [
          {
            foreignKeyName: "ad_daily_metrics_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_daily_metrics_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "ad_campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_delivery_events: {
        Row: {
          ad_account_id: string
          ad_unit_id: string
          billable: boolean
          campaign_id: string
          created_at: string
          event_type: string
          id: number
          idempotency_key: string
          placement: string
          reject_reason: string | null
          rolled_up_at: string | null
          user_id: string | null
        }
        Insert: {
          ad_account_id: string
          ad_unit_id: string
          billable?: boolean
          campaign_id: string
          created_at?: string
          event_type: string
          id?: never
          idempotency_key: string
          placement?: string
          reject_reason?: string | null
          rolled_up_at?: string | null
          user_id?: string | null
        }
        Update: {
          ad_account_id?: string
          ad_unit_id?: string
          billable?: boolean
          campaign_id?: string
          created_at?: string
          event_type?: string
          id?: never
          idempotency_key?: string
          placement?: string
          reject_reason?: string | null
          rolled_up_at?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ad_delivery_events_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_delivery_events_ad_unit_id_fkey"
            columns: ["ad_unit_id"]
            isOneToOne: false
            referencedRelation: "ad_units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_delivery_events_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "ad_campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_ledger_accounts: {
        Row: {
          ad_account_id: string
          available_cents: number
          currency: string
          deposited_cents: number
          reserved_cents: number
          spent_cents: number
          updated_at: string
        }
        Insert: {
          ad_account_id: string
          available_cents?: number
          currency: string
          deposited_cents?: number
          reserved_cents?: number
          spent_cents?: number
          updated_at?: string
        }
        Update: {
          ad_account_id?: string
          available_cents?: number
          currency?: string
          deposited_cents?: number
          reserved_cents?: number
          spent_cents?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ad_ledger_accounts_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: true
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_ledger_entries: {
        Row: {
          actor_id: string | null
          ad_account_id: string
          amount_cents: number
          available_after_cents: number
          campaign_id: string | null
          created_at: string
          currency: string
          delta_available_cents: number
          delta_reserved_cents: number
          delta_spent_cents: number
          entry_type: string
          event_id: string | null
          id: number
          idempotency_key: string
          reason: string | null
          reserved_after_cents: number
          transaction_id: string
        }
        Insert: {
          actor_id?: string | null
          ad_account_id: string
          amount_cents: number
          available_after_cents: number
          campaign_id?: string | null
          created_at?: string
          currency: string
          delta_available_cents: number
          delta_reserved_cents: number
          delta_spent_cents: number
          entry_type: string
          event_id?: string | null
          id?: never
          idempotency_key: string
          reason?: string | null
          reserved_after_cents: number
          transaction_id?: string
        }
        Update: {
          actor_id?: string | null
          ad_account_id?: string
          amount_cents?: number
          available_after_cents?: number
          campaign_id?: string | null
          created_at?: string
          currency?: string
          delta_available_cents?: number
          delta_reserved_cents?: number
          delta_spent_cents?: number
          entry_type?: string
          event_id?: string | null
          id?: never
          idempotency_key?: string
          reason?: string | null
          reserved_after_cents?: number
          transaction_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ad_ledger_entries_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_ledger_entries_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "ad_campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_manual_deposits: {
        Row: {
          ad_account_id: string
          amount_cents: number
          created_at: string
          currency: string
          handled_at: string | null
          handled_by: string | null
          handled_note: string | null
          id: string
          ledger_transaction_id: string | null
          note: string | null
          payer_reference: string | null
          payment_claim_id: string | null
          received_cents: number | null
          received_currency: string | null
          reference: string
          requested_by: string
          status: string
          updated_at: string
        }
        Insert: {
          ad_account_id: string
          amount_cents: number
          created_at?: string
          currency: string
          handled_at?: string | null
          handled_by?: string | null
          handled_note?: string | null
          id?: string
          ledger_transaction_id?: string | null
          note?: string | null
          payer_reference?: string | null
          payment_claim_id?: string | null
          received_cents?: number | null
          received_currency?: string | null
          reference: string
          requested_by: string
          status?: string
          updated_at?: string
        }
        Update: {
          ad_account_id?: string
          amount_cents?: number
          created_at?: string
          currency?: string
          handled_at?: string | null
          handled_by?: string | null
          handled_note?: string | null
          id?: string
          ledger_transaction_id?: string | null
          note?: string | null
          payer_reference?: string | null
          payment_claim_id?: string | null
          received_cents?: number | null
          received_currency?: string | null
          reference?: string
          requested_by?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ad_manual_deposits_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_media_assets: {
        Row: {
          ad_account_id: string
          byte_size: number
          created_at: string
          height: number
          id: string
          media_key: string
          media_type: string
          sha256: string
          uploaded_by: string
          width: number
        }
        Insert: {
          ad_account_id: string
          byte_size: number
          created_at?: string
          height: number
          id?: string
          media_key: string
          media_type: string
          sha256: string
          uploaded_by: string
          width: number
        }
        Update: {
          ad_account_id?: string
          byte_size?: number
          created_at?: string
          height?: number
          id?: string
          media_key?: string
          media_type?: string
          sha256?: string
          uploaded_by?: string
          width?: number
        }
        Relationships: [
          {
            foreignKeyName: "ad_media_assets_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_moderation_cases: {
        Row: {
          ad_account_id: string
          campaign_id: string | null
          created_at: string
          decision: string | null
          id: string
          kind: string
          note: string | null
          policy_flags: Json
          requires_senior: boolean
          resolved_at: string | null
          resolved_by: string | null
          status: string
        }
        Insert: {
          ad_account_id: string
          campaign_id?: string | null
          created_at?: string
          decision?: string | null
          id?: string
          kind: string
          note?: string | null
          policy_flags?: Json
          requires_senior?: boolean
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Update: {
          ad_account_id?: string
          campaign_id?: string | null
          created_at?: string
          decision?: string | null
          id?: string
          kind?: string
          note?: string | null
          policy_flags?: Json
          requires_senior?: boolean
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "ad_moderation_cases_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_moderation_cases_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "ad_campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_payments: {
        Row: {
          ad_account_id: string
          amount_cents: number
          completed_at: string | null
          created_at: string
          created_by: string
          currency: string
          id: string
          ledger_transaction_id: string | null
          provider: string
          provider_payment_intent: string | null
          provider_session_id: string | null
          refunded_cents: number
          status: string
        }
        Insert: {
          ad_account_id: string
          amount_cents: number
          completed_at?: string | null
          created_at?: string
          created_by: string
          currency: string
          id?: string
          ledger_transaction_id?: string | null
          provider?: string
          provider_payment_intent?: string | null
          provider_session_id?: string | null
          refunded_cents?: number
          status?: string
        }
        Update: {
          ad_account_id?: string
          amount_cents?: number
          completed_at?: string | null
          created_at?: string
          created_by?: string
          currency?: string
          id?: string
          ledger_transaction_id?: string | null
          provider?: string
          provider_payment_intent?: string | null
          provider_session_id?: string | null
          refunded_cents?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "ad_payments_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_placements: {
        Row: {
          bookable: boolean
          code: string
          formats: string[]
          label: string
          sort_order: number
        }
        Insert: {
          bookable?: boolean
          code: string
          formats: string[]
          label: string
          sort_order?: number
        }
        Update: {
          bookable?: boolean
          code?: string
          formats?: string[]
          label?: string
          sort_order?: number
        }
        Relationships: []
      }
      ad_plans: {
        Row: {
          created_at: string
          currency: string
          display_seconds: number | null
          duration_days: number
          id: string
          is_active: boolean
          name: string
          placement: string
          price_cents: number
          sort_order: number
        }
        Insert: {
          created_at?: string
          currency?: string
          display_seconds?: number | null
          duration_days: number
          id?: string
          is_active?: boolean
          name: string
          placement: string
          price_cents: number
          sort_order?: number
        }
        Update: {
          created_at?: string
          currency?: string
          display_seconds?: number | null
          duration_days?: number
          id?: string
          is_active?: boolean
          name?: string
          placement?: string
          price_cents?: number
          sort_order?: number
        }
        Relationships: []
      }
      ad_sets: {
        Row: {
          ad_account_id: string
          bid_cents: number | null
          billing_event: string
          campaign_id: string
          created_at: string
          frequency_cap_per_day: number
          id: string
          name: string
          placements: string[]
          targeting: Json
          updated_at: string
        }
        Insert: {
          ad_account_id: string
          bid_cents?: number | null
          billing_event?: string
          campaign_id: string
          created_at?: string
          frequency_cap_per_day?: number
          id?: string
          name?: string
          placements?: string[]
          targeting?: Json
          updated_at?: string
        }
        Update: {
          ad_account_id?: string
          bid_cents?: number | null
          billing_event?: string
          campaign_id?: string
          created_at?: string
          frequency_cap_per_day?: number
          id?: string
          name?: string
          placements?: string[]
          targeting?: Json
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ad_sets_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_sets_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "ad_campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      ad_units: {
        Row: {
          ad_account_id: string
          ad_set_id: string
          created_at: string
          creative_id: string
          id: string
          status: string
        }
        Insert: {
          ad_account_id: string
          ad_set_id: string
          created_at?: string
          creative_id: string
          id?: string
          status?: string
        }
        Update: {
          ad_account_id?: string
          ad_set_id?: string
          created_at?: string
          creative_id?: string
          id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "ad_units_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_units_ad_set_id_fkey"
            columns: ["ad_set_id"]
            isOneToOne: false
            referencedRelation: "ad_sets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_units_creative_id_fkey"
            columns: ["creative_id"]
            isOneToOne: false
            referencedRelation: "ad_creatives"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_user_messages: {
        Row: {
          created_at: string
          id: string
          image_url: string | null
          is_read: boolean | null
          message: string | null
          receiver_id: string
          reply_to_id: string | null
          sender_id: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          image_url?: string | null
          is_read?: boolean | null
          message?: string | null
          receiver_id: string
          reply_to_id?: string | null
          sender_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          image_url?: string | null
          is_read?: boolean | null
          message?: string | null
          receiver_id?: string
          reply_to_id?: string | null
          sender_id?: string | null
        }
        Relationships: []
      }
      ads_settings: {
        Row: {
          description: string | null
          is_public: boolean
          key: string
          updated_at: string
          updated_by: string | null
          value: Json
        }
        Insert: {
          description?: string | null
          is_public?: boolean
          key: string
          updated_at?: string
          updated_by?: string | null
          value: Json
        }
        Update: {
          description?: string | null
          is_public?: boolean
          key?: string
          updated_at?: string
          updated_by?: string | null
          value?: Json
        }
        Relationships: []
      }
      ads_sso_grants: {
        Row: {
          challenge: string
          code_hash: string
          created_at: string
          expires_at: string
          used_at: string | null
          user_id: string
        }
        Insert: {
          challenge: string
          code_hash: string
          created_at?: string
          expires_at?: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          challenge?: string
          code_hash?: string
          created_at?: string
          expires_at?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      advertisements: {
        Row: {
          business_page_id: string | null
          code_ref: string | null
          content: string | null
          created_at: string | null
          cta_label: string | null
          display_seconds: number | null
          duration_days: number | null
          expires_at: string | null
          id: string
          image_url: string | null
          link_url: string | null
          placement: string | null
          plan_id: string | null
          review_note: string | null
          reviewed_at: string | null
          status: string | null
          submitted_by: string | null
          target_continent: string | null
          target_country: string | null
          target_group_id: string | null
          title: string | null
          type: string | null
        }
        Insert: {
          business_page_id?: string | null
          code_ref?: string | null
          content?: string | null
          created_at?: string | null
          cta_label?: string | null
          display_seconds?: number | null
          duration_days?: number | null
          expires_at?: string | null
          id?: string
          image_url?: string | null
          link_url?: string | null
          placement?: string | null
          plan_id?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          status?: string | null
          submitted_by?: string | null
          target_continent?: string | null
          target_country?: string | null
          target_group_id?: string | null
          title?: string | null
          type?: string | null
        }
        Update: {
          business_page_id?: string | null
          code_ref?: string | null
          content?: string | null
          created_at?: string | null
          cta_label?: string | null
          display_seconds?: number | null
          duration_days?: number | null
          expires_at?: string | null
          id?: string
          image_url?: string | null
          link_url?: string | null
          placement?: string | null
          plan_id?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          status?: string | null
          submitted_by?: string | null
          target_continent?: string | null
          target_country?: string | null
          target_group_id?: string | null
          title?: string | null
          type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "advertisements_business_page_id_fkey"
            columns: ["business_page_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "advertisements_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "ad_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "advertisements_target_group_id_fkey"
            columns: ["target_group_id"]
            isOneToOne: false
            referencedRelation: "community_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_credit_costs: {
        Row: {
          credit_cost: number
          feature_key: string
          is_advanced: boolean
          updated_at: string
        }
        Insert: {
          credit_cost: number
          feature_key: string
          is_advanced?: boolean
          updated_at?: string
        }
        Update: {
          credit_cost?: number
          feature_key?: string
          is_advanced?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      ai_credit_packages: {
        Row: {
          created_at: string
          credits_amount: number
          currency: string
          id: string
          is_active: boolean
          name: string
          price_cents: number
          sort_order: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          credits_amount: number
          currency?: string
          id?: string
          is_active?: boolean
          name: string
          price_cents: number
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          credits_amount?: number
          currency?: string
          id?: string
          is_active?: boolean
          name?: string
          price_cents?: number
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      ai_credit_purchase_requests: {
        Row: {
          created_at: string
          credits_amount: number
          handled_at: string | null
          handled_by: string | null
          handled_note: string | null
          id: string
          note: string | null
          package_id: string
          reference: string | null
          status: string
          transaction_id: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          credits_amount: number
          handled_at?: string | null
          handled_by?: string | null
          handled_note?: string | null
          id?: string
          note?: string | null
          package_id: string
          reference?: string | null
          status?: string
          transaction_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          credits_amount?: number
          handled_at?: string | null
          handled_by?: string | null
          handled_note?: string | null
          id?: string
          note?: string | null
          package_id?: string
          reference?: string | null
          status?: string
          transaction_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_credit_purchase_requests_handled_by_fkey"
            columns: ["handled_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_credit_purchase_requests_handled_by_fkey"
            columns: ["handled_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_credit_purchase_requests_package_id_fkey"
            columns: ["package_id"]
            isOneToOne: false
            referencedRelation: "ai_credit_packages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_credit_purchase_requests_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "ai_credit_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_credit_purchase_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_credit_purchase_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_credit_purchases: {
        Row: {
          amount_cents: number
          checkout_id: string | null
          created_at: string
          credits_amount: number
          currency: string
          id: string
          package_id: string | null
          provider_payment_intent: string | null
          provider_session_id: string
          reversed_cents: number
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          amount_cents: number
          checkout_id?: string | null
          created_at?: string
          credits_amount: number
          currency?: string
          id?: string
          package_id?: string | null
          provider_payment_intent?: string | null
          provider_session_id: string
          reversed_cents?: number
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          amount_cents?: number
          checkout_id?: string | null
          created_at?: string
          credits_amount?: number
          currency?: string
          id?: string
          package_id?: string | null
          provider_payment_intent?: string | null
          provider_session_id?: string
          reversed_cents?: number
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_credit_purchases_checkout_id_fkey"
            columns: ["checkout_id"]
            isOneToOne: true
            referencedRelation: "payment_checkouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_credit_purchases_package_id_fkey"
            columns: ["package_id"]
            isOneToOne: false
            referencedRelation: "ai_credit_packages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_credit_purchases_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_credit_purchases_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_credit_transactions: {
        Row: {
          actor_id: string | null
          amount: number
          balance_after: number
          created_at: string
          feature: string | null
          id: string
          reason: string | null
          related_purchase_id: string | null
          related_transaction_id: string | null
          type: string
          user_id: string
        }
        Insert: {
          actor_id?: string | null
          amount: number
          balance_after: number
          created_at?: string
          feature?: string | null
          id?: string
          reason?: string | null
          related_purchase_id?: string | null
          related_transaction_id?: string | null
          type: string
          user_id: string
        }
        Update: {
          actor_id?: string | null
          amount?: number
          balance_after?: number
          created_at?: string
          feature?: string | null
          id?: string
          reason?: string | null
          related_purchase_id?: string | null
          related_transaction_id?: string | null
          type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_credit_transactions_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_credit_transactions_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_credit_transactions_related_purchase_id_fkey"
            columns: ["related_purchase_id"]
            isOneToOne: false
            referencedRelation: "ai_credit_purchases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_credit_transactions_related_transaction_id_fkey"
            columns: ["related_transaction_id"]
            isOneToOne: false
            referencedRelation: "ai_credit_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_credit_transactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_credit_transactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_credit_wallets: {
        Row: {
          balance: number
          created_at: string
          id: string
          lifetime_purchased: number
          lifetime_used: number
          updated_at: string
        }
        Insert: {
          balance?: number
          created_at?: string
          id: string
          lifetime_purchased?: number
          lifetime_used?: number
          updated_at?: string
        }
        Update: {
          balance?: number
          created_at?: string
          id?: string
          lifetime_purchased?: number
          lifetime_used?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_credit_wallets_id_fkey"
            columns: ["id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_credit_wallets_id_fkey"
            columns: ["id"]
            isOneToOne: true
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_model_prices: {
        Row: {
          input_usd_per_mtok: number
          is_active: boolean
          label: string
          model_id: string
          output_usd_per_mtok: number
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          input_usd_per_mtok: number
          is_active?: boolean
          label: string
          model_id: string
          output_usd_per_mtok: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          input_usd_per_mtok?: number
          is_active?: boolean
          label?: string
          model_id?: string
          output_usd_per_mtok?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_model_prices_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_model_prices_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_plans: {
        Row: {
          billing_interval: string
          code: string
          created_at: string
          currency: string
          description_en: string | null
          description_pt: string | null
          id: string
          included_credits: number
          is_active: boolean
          is_default: boolean
          name: string
          perks_en: string | null
          perks_pt: string | null
          price_amount: number
          session_limit: number
          session_window_hours: number
          sort_order: number
          updated_at: string
          weekly_advanced_limit: number
          weekly_limit: number
        }
        Insert: {
          billing_interval?: string
          code: string
          created_at?: string
          currency?: string
          description_en?: string | null
          description_pt?: string | null
          id?: string
          included_credits?: number
          is_active?: boolean
          is_default?: boolean
          name: string
          perks_en?: string | null
          perks_pt?: string | null
          price_amount?: number
          session_limit?: number
          session_window_hours?: number
          sort_order?: number
          updated_at?: string
          weekly_advanced_limit?: number
          weekly_limit?: number
        }
        Update: {
          billing_interval?: string
          code?: string
          created_at?: string
          currency?: string
          description_en?: string | null
          description_pt?: string | null
          id?: string
          included_credits?: number
          is_active?: boolean
          is_default?: boolean
          name?: string
          perks_en?: string | null
          perks_pt?: string | null
          price_amount?: number
          session_limit?: number
          session_window_hours?: number
          sort_order?: number
          updated_at?: string
          weekly_advanced_limit?: number
          weekly_limit?: number
        }
        Relationships: [
          {
            foreignKeyName: "ai_plans_currency_fkey"
            columns: ["currency"]
            isOneToOne: false
            referencedRelation: "financial_currencies"
            referencedColumns: ["code"]
          },
        ]
      }
      ai_settings: {
        Row: {
          credit_value_usd: number
          id: boolean
          max_input_tokens: number
          max_output_tokens: number
          reservation_ttl_minutes: number
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          credit_value_usd?: number
          id?: boolean
          max_input_tokens?: number
          max_output_tokens?: number
          reservation_ttl_minutes?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          credit_value_usd?: number
          id?: boolean
          max_input_tokens?: number
          max_output_tokens?: number
          reservation_ttl_minutes?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_subscription_requests: {
        Row: {
          created_at: string
          cycles: number
          handled_at: string | null
          handled_by: string | null
          handled_note: string | null
          id: string
          note: string | null
          plan_id: string
          reference: string | null
          status: string
          subscription_id: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          cycles?: number
          handled_at?: string | null
          handled_by?: string | null
          handled_note?: string | null
          id?: string
          note?: string | null
          plan_id: string
          reference?: string | null
          status?: string
          subscription_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          cycles?: number
          handled_at?: string | null
          handled_by?: string | null
          handled_note?: string | null
          id?: string
          note?: string | null
          plan_id?: string
          reference?: string | null
          status?: string
          subscription_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_subscription_requests_handled_by_fkey"
            columns: ["handled_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_subscription_requests_handled_by_fkey"
            columns: ["handled_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_subscription_requests_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "ai_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_subscription_requests_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "ai_subscriptions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_subscription_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_subscription_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_subscriptions: {
        Row: {
          activated_by: string | null
          cancel_at_period_end: boolean
          cancelled_at: string | null
          cancelled_by: string | null
          created_at: string
          current_period_end: string
          current_period_start: string
          id: string
          note: string | null
          payment_claim_id: string | null
          plan_id: string
          provider_checked_at: string | null
          provider_customer_id: string | null
          provider_period_end: string | null
          provider_subscription_id: string | null
          source: string
          started_at: string
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          activated_by?: string | null
          cancel_at_period_end?: boolean
          cancelled_at?: string | null
          cancelled_by?: string | null
          created_at?: string
          current_period_end: string
          current_period_start?: string
          id?: string
          note?: string | null
          payment_claim_id?: string | null
          plan_id: string
          provider_checked_at?: string | null
          provider_customer_id?: string | null
          provider_period_end?: string | null
          provider_subscription_id?: string | null
          source?: string
          started_at?: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          activated_by?: string | null
          cancel_at_period_end?: boolean
          cancelled_at?: string | null
          cancelled_by?: string | null
          created_at?: string
          current_period_end?: string
          current_period_start?: string
          id?: string
          note?: string | null
          payment_claim_id?: string | null
          plan_id?: string
          provider_checked_at?: string | null
          provider_customer_id?: string | null
          provider_period_end?: string | null
          provider_subscription_id?: string | null
          source?: string
          started_at?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_subscriptions_activated_by_fkey"
            columns: ["activated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_subscriptions_activated_by_fkey"
            columns: ["activated_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_subscriptions_cancelled_by_fkey"
            columns: ["cancelled_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_subscriptions_cancelled_by_fkey"
            columns: ["cancelled_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_subscriptions_payment_claim_id_fkey"
            columns: ["payment_claim_id"]
            isOneToOne: false
            referencedRelation: "payment_claims"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_subscriptions_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "ai_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_subscriptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_subscriptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_turn_reservations: {
        Row: {
          created_at: string
          credit_transaction_id: string | null
          estimated_input_tokens: number
          expires_at: string
          feature: string
          held_units: number
          id: string
          input_tokens: number | null
          is_advanced: boolean
          max_output_tokens: number
          model_id: string
          output_tokens: number | null
          plan_id: string | null
          release_reason: string | null
          session_id: string | null
          settled_at: string | null
          settled_model_id: string | null
          settled_units: number | null
          source: string
          status: string
          usage_event_id: string | null
          user_id: string
          week_start: string | null
        }
        Insert: {
          created_at?: string
          credit_transaction_id?: string | null
          estimated_input_tokens: number
          expires_at: string
          feature: string
          held_units: number
          id?: string
          input_tokens?: number | null
          is_advanced?: boolean
          max_output_tokens: number
          model_id: string
          output_tokens?: number | null
          plan_id?: string | null
          release_reason?: string | null
          session_id?: string | null
          settled_at?: string | null
          settled_model_id?: string | null
          settled_units?: number | null
          source: string
          status?: string
          usage_event_id?: string | null
          user_id: string
          week_start?: string | null
        }
        Update: {
          created_at?: string
          credit_transaction_id?: string | null
          estimated_input_tokens?: number
          expires_at?: string
          feature?: string
          held_units?: number
          id?: string
          input_tokens?: number | null
          is_advanced?: boolean
          max_output_tokens?: number
          model_id?: string
          output_tokens?: number | null
          plan_id?: string | null
          release_reason?: string | null
          session_id?: string | null
          settled_at?: string | null
          settled_model_id?: string | null
          settled_units?: number | null
          source?: string
          status?: string
          usage_event_id?: string | null
          user_id?: string
          week_start?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_turn_reservations_credit_transaction_id_fkey"
            columns: ["credit_transaction_id"]
            isOneToOne: false
            referencedRelation: "ai_credit_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_turn_reservations_feature_fkey"
            columns: ["feature"]
            isOneToOne: false
            referencedRelation: "ai_credit_costs"
            referencedColumns: ["feature_key"]
          },
          {
            foreignKeyName: "ai_turn_reservations_model_id_fkey"
            columns: ["model_id"]
            isOneToOne: false
            referencedRelation: "ai_model_prices"
            referencedColumns: ["model_id"]
          },
          {
            foreignKeyName: "ai_turn_reservations_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "ai_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_turn_reservations_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "ai_usage_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_turn_reservations_settled_model_id_fkey"
            columns: ["settled_model_id"]
            isOneToOne: false
            referencedRelation: "ai_model_prices"
            referencedColumns: ["model_id"]
          },
          {
            foreignKeyName: "ai_turn_reservations_usage_event_id_fkey"
            columns: ["usage_event_id"]
            isOneToOne: false
            referencedRelation: "ai_usage_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_turn_reservations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_turn_reservations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_usage_events: {
        Row: {
          created_at: string
          credit_transaction_id: string | null
          feature: string
          id: string
          input_tokens: number | null
          is_advanced: boolean
          model_id: string | null
          output_tokens: number | null
          plan_id: string | null
          prompt_version: string | null
          refund_reason: string | null
          refunded_at: string | null
          reservation_id: string | null
          session_id: string | null
          source: string
          tokens_estimated: boolean
          units: number
          user_id: string
          week_start: string | null
        }
        Insert: {
          created_at?: string
          credit_transaction_id?: string | null
          feature: string
          id?: string
          input_tokens?: number | null
          is_advanced?: boolean
          model_id?: string | null
          output_tokens?: number | null
          plan_id?: string | null
          prompt_version?: string | null
          refund_reason?: string | null
          refunded_at?: string | null
          reservation_id?: string | null
          session_id?: string | null
          source: string
          tokens_estimated?: boolean
          units: number
          user_id: string
          week_start?: string | null
        }
        Update: {
          created_at?: string
          credit_transaction_id?: string | null
          feature?: string
          id?: string
          input_tokens?: number | null
          is_advanced?: boolean
          model_id?: string | null
          output_tokens?: number | null
          plan_id?: string | null
          prompt_version?: string | null
          refund_reason?: string | null
          refunded_at?: string | null
          reservation_id?: string | null
          session_id?: string | null
          source?: string
          tokens_estimated?: boolean
          units?: number
          user_id?: string
          week_start?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_usage_events_credit_transaction_id_fkey"
            columns: ["credit_transaction_id"]
            isOneToOne: false
            referencedRelation: "ai_credit_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_usage_events_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "ai_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_usage_events_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "ai_turn_reservations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_usage_events_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "ai_usage_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_usage_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_usage_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_usage_sessions: {
        Row: {
          advanced_units_used: number
          expires_at: string
          id: string
          plan_id: string | null
          started_at: string
          units_used: number
          user_id: string
        }
        Insert: {
          advanced_units_used?: number
          expires_at: string
          id?: string
          plan_id?: string | null
          started_at?: string
          units_used?: number
          user_id: string
        }
        Update: {
          advanced_units_used?: number
          expires_at?: string
          id?: string
          plan_id?: string | null
          started_at?: string
          units_used?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_usage_sessions_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "ai_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_usage_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_usage_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_usage_weeks: {
        Row: {
          advanced_units_used: number
          units_used: number
          user_id: string
          week_end: string
          week_start: string
        }
        Insert: {
          advanced_units_used?: number
          units_used?: number
          user_id: string
          week_end: string
          week_start: string
        }
        Update: {
          advanced_units_used?: number
          units_used?: number
          user_id?: string
          week_end?: string
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_usage_weeks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_usage_weeks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_accounts: {
        Row: {
          account_holder: string
          account_number: string
          bank_name: string
          country: string | null
          created_at: string
          created_by: string | null
          currency: string
          deactivated_at: string | null
          deactivated_by: string | null
          id: string
          instructions: string | null
          is_active: boolean
          sort_order: number
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          account_holder: string
          account_number: string
          bank_name: string
          country?: string | null
          created_at?: string
          created_by?: string | null
          currency: string
          deactivated_at?: string | null
          deactivated_by?: string | null
          id?: string
          instructions?: string | null
          is_active?: boolean
          sort_order?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          account_holder?: string
          account_number?: string
          bank_name?: string
          country?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string
          deactivated_at?: string | null
          deactivated_by?: string | null
          id?: string
          instructions?: string | null
          is_active?: boolean
          sort_order?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bank_accounts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_accounts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_accounts_currency_fkey"
            columns: ["currency"]
            isOneToOne: false
            referencedRelation: "financial_currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "bank_accounts_deactivated_by_fkey"
            columns: ["deactivated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_accounts_deactivated_by_fkey"
            columns: ["deactivated_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_accounts_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_accounts_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      crypto_assets: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          name: string
          sort_order: number
          symbol: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name: string
          sort_order?: number
          symbol: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name?: string
          sort_order?: number
          symbol?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      crypto_networks: {
        Row: {
          address: string
          asset_id: string
          chain_kind: string
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          name: string
          qr_asset: string | null
          sort_order: number
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          address: string
          asset_id: string
          chain_kind: string
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name: string
          qr_asset?: string | null
          sort_order?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          address?: string
          asset_id?: string
          chain_kind?: string
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          name?: string
          qr_asset?: string | null
          sort_order?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "crypto_networks_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "crypto_assets"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_cycles: {
        Row: {
          business_id: string
          cancelled_at: string | null
          cancelled_by: string | null
          created_at: string
          grace_until: string | null
          id: string
          next_billing_at: string
          pricing_plan_id: string
          status: string
          updated_at: string
        }
        Insert: {
          business_id: string
          cancelled_at?: string | null
          cancelled_by?: string | null
          created_at?: string
          grace_until?: string | null
          id?: string
          next_billing_at: string
          pricing_plan_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          cancelled_at?: string | null
          cancelled_by?: string | null
          created_at?: string
          grace_until?: string | null
          id?: string
          next_billing_at?: string
          pricing_plan_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_cycles_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "billing_cycles_cancelled_by_fkey"
            columns: ["cancelled_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "billing_cycles_cancelled_by_fkey"
            columns: ["cancelled_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "billing_cycles_pricing_plan_id_fkey"
            columns: ["pricing_plan_id"]
            isOneToOne: false
            referencedRelation: "financial_pricing_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      blog_posts: {
        Row: {
          author_id: string | null
          author_name: string | null
          category: string | null
          content: string
          cover_image: string | null
          created_at: string | null
          id: string
          is_news: boolean
          is_published: boolean | null
          read_time: number | null
          slug: string
          summary: string | null
          title: string
          urgency: string | null
        }
        Insert: {
          author_id?: string | null
          author_name?: string | null
          category?: string | null
          content: string
          cover_image?: string | null
          created_at?: string | null
          id?: string
          is_news?: boolean
          is_published?: boolean | null
          read_time?: number | null
          slug: string
          summary?: string | null
          title: string
          urgency?: string | null
        }
        Update: {
          author_id?: string | null
          author_name?: string | null
          category?: string | null
          content?: string
          cover_image?: string | null
          created_at?: string | null
          id?: string
          is_news?: boolean
          is_published?: boolean | null
          read_time?: number | null
          slug?: string
          summary?: string | null
          title?: string
          urgency?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "blog_posts_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blog_posts_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      bookings: {
        Row: {
          booking_date: string
          booking_time: string
          business_id: string | null
          busy_until: string
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          created_at: string | null
          currency: string | null
          customer_time_zone: string | null
          decided_at: string | null
          decision_reason: string | null
          duration_minutes: number
          ends_at: string
          id: string
          mode: string
          price: number | null
          service_id: string | null
          starts_at: string
          status: string | null
          time_zone: string
          updated_at: string
          user_id: string | null
          zone_assumed: boolean
        }
        Insert: {
          booking_date?: string
          booking_time?: string
          business_id?: string | null
          busy_until: string
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          created_at?: string | null
          currency?: string | null
          customer_time_zone?: string | null
          decided_at?: string | null
          decision_reason?: string | null
          duration_minutes: number
          ends_at: string
          id?: string
          mode?: string
          price?: number | null
          service_id?: string | null
          starts_at: string
          status?: string | null
          time_zone: string
          updated_at?: string
          user_id?: string | null
          zone_assumed?: boolean
        }
        Update: {
          booking_date?: string
          booking_time?: string
          business_id?: string | null
          busy_until?: string
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          created_at?: string | null
          currency?: string | null
          customer_time_zone?: string | null
          decided_at?: string | null
          decision_reason?: string | null
          duration_minutes?: number
          ends_at?: string
          id?: string
          mode?: string
          price?: number | null
          service_id?: string | null
          starts_at?: string
          status?: string | null
          time_zone?: string
          updated_at?: string
          user_id?: string | null
          zone_assumed?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "bookings_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      business_followers: {
        Row: {
          business_id: string
          created_at: string
          id: string
          user_id: string
        }
        Insert: {
          business_id: string
          created_at?: string
          id?: string
          user_id: string
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_followers_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_followers_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_followers_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      business_profiles: {
        Row: {
          address: string | null
          admin_message: string | null
          bio: string | null
          business_name: string | null
          categories: string[] | null
          category: string | null
          continent_id: string | null
          country_id: string | null
          cover_background_id: string | null
          cover_url: string | null
          created_at: string | null
          deactivated_until: string | null
          deactivation_reason: string | null
          email: string | null
          followers_count: number
          id: string
          is_verified: boolean | null
          logo_url: string | null
          moderated_at: string | null
          moderated_by: string | null
          name: string | null
          owner_id: string | null
          phone: string | null
          public_id: string | null
          reviews_count: number | null
          status: string | null
          timezone: string | null
          updated_at: string | null
        }
        Insert: {
          address?: string | null
          admin_message?: string | null
          bio?: string | null
          business_name?: string | null
          categories?: string[] | null
          category?: string | null
          continent_id?: string | null
          country_id?: string | null
          cover_background_id?: string | null
          cover_url?: string | null
          created_at?: string | null
          deactivated_until?: string | null
          deactivation_reason?: string | null
          email?: string | null
          followers_count?: number
          id?: string
          is_verified?: boolean | null
          logo_url?: string | null
          moderated_at?: string | null
          moderated_by?: string | null
          name?: string | null
          owner_id?: string | null
          phone?: string | null
          public_id?: string | null
          reviews_count?: number | null
          status?: string | null
          timezone?: string | null
          updated_at?: string | null
        }
        Update: {
          address?: string | null
          admin_message?: string | null
          bio?: string | null
          business_name?: string | null
          categories?: string[] | null
          category?: string | null
          continent_id?: string | null
          country_id?: string | null
          cover_background_id?: string | null
          cover_url?: string | null
          created_at?: string | null
          deactivated_until?: string | null
          deactivation_reason?: string | null
          email?: string | null
          followers_count?: number
          id?: string
          is_verified?: boolean | null
          logo_url?: string | null
          moderated_at?: string | null
          moderated_by?: string | null
          name?: string | null
          owner_id?: string | null
          phone?: string | null
          public_id?: string | null
          reviews_count?: number | null
          status?: string | null
          timezone?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "business_profiles_continent_id_fkey"
            columns: ["continent_id"]
            isOneToOne: false
            referencedRelation: "continents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_profiles_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_profiles_moderated_by_fkey"
            columns: ["moderated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_profiles_moderated_by_fkey"
            columns: ["moderated_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_profiles_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_profiles_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_history: {
        Row: {
          answer: string
          created_at: string
          event_id: string
          id: string
          question: string
          user_id: string
        }
        Insert: {
          answer: string
          created_at?: string
          event_id: string
          id?: string
          question: string
          user_id: string
        }
        Update: {
          answer?: string
          created_at?: string
          event_id?: string
          id?: string
          question?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_history_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_history_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      comment_likes: {
        Row: {
          author_id: string
          comment_id: string
          created_at: string | null
          id: string
        }
        Insert: {
          author_id: string
          comment_id: string
          created_at?: string | null
          id?: string
        }
        Update: {
          author_id?: string
          comment_id?: string
          created_at?: string | null
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "comment_likes_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comment_likes_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comment_likes_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "comments"
            referencedColumns: ["id"]
          },
        ]
      }
      comments: {
        Row: {
          author_id: string
          content: string
          created_at: string | null
          id: string
          likes_count: number
          parent_id: string | null
          post_id: string | null
          short_id: string | null
          story_id: string | null
        }
        Insert: {
          author_id: string
          content: string
          created_at?: string | null
          id?: string
          likes_count?: number
          parent_id?: string | null
          post_id?: string | null
          short_id?: string | null
          story_id?: string | null
        }
        Update: {
          author_id?: string
          content?: string
          created_at?: string | null
          id?: string
          likes_count?: number
          parent_id?: string | null
          post_id?: string | null
          short_id?: string | null
          story_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "comments_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comments_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comments_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comments_short_id_fkey"
            columns: ["short_id"]
            isOneToOne: false
            referencedRelation: "shorts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comments_story_id_fkey"
            columns: ["story_id"]
            isOneToOne: false
            referencedRelation: "turismo_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      communities: {
        Row: {
          country_id: string
          created_at: string
          id: string
          status: string
          updated_at: string
        }
        Insert: {
          country_id: string
          created_at?: string
          id?: string
          status?: string
          updated_at?: string
        }
        Update: {
          country_id?: string
          created_at?: string
          id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "communities_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: true
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
        ]
      }
      community_audit_log: {
        Row: {
          action: string
          actor_id: string | null
          actor_role: string
          city: string | null
          city_key: string | null
          country_id: string | null
          created_at: string
          event_id: string | null
          id: number
          new_state: Json | null
          outcome: string
          previous_state: Json | null
          target_id: string | null
          target_resource: string | null
          target_user_id: string | null
        }
        Insert: {
          action: string
          actor_id?: string | null
          actor_role: string
          city?: string | null
          city_key?: string | null
          country_id?: string | null
          created_at?: string
          event_id?: string | null
          id?: never
          new_state?: Json | null
          outcome?: string
          previous_state?: Json | null
          target_id?: string | null
          target_resource?: string | null
          target_user_id?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_role?: string
          city?: string | null
          city_key?: string | null
          country_id?: string | null
          created_at?: string
          event_id?: string | null
          id?: never
          new_state?: Json | null
          outcome?: string
          previous_state?: Json | null
          target_id?: string | null
          target_resource?: string | null
          target_user_id?: string | null
        }
        Relationships: []
      }
      community_communications: {
        Row: {
          actor_id: string | null
          body: string
          city: string | null
          city_key: string | null
          country_id: string
          created_at: string
          event_id: string | null
          id: string
          recipient_count: number
          scope: string
          subject: string
        }
        Insert: {
          actor_id?: string | null
          body: string
          city?: string | null
          city_key?: string | null
          country_id: string
          created_at?: string
          event_id?: string | null
          id?: string
          recipient_count?: number
          scope: string
          subject: string
        }
        Update: {
          actor_id?: string | null
          body?: string
          city?: string | null
          city_key?: string | null
          country_id?: string
          created_at?: string
          event_id?: string | null
          id?: string
          recipient_count?: number
          scope?: string
          subject?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_communications_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_communications_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_communications_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_communications_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      community_contributions: {
        Row: {
          amount: number
          beneficiary_amount: number | null
          city: string | null
          city_key: string | null
          confirmed_at: string | null
          confirmed_by: string | null
          country_id: string
          created_at: string
          currency: string
          declared_at: string | null
          event_id: string | null
          help_request_id: string | null
          id: string
          idempotency_key: string | null
          note: string | null
          platform_amount: number | null
          platform_fee_bps: number | null
          registration_id: string | null
          rejected_at: string | null
          rejected_by: string | null
          rejection_reason: string | null
          source_type: string | null
          status: string
          user_id: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        Insert: {
          amount: number
          beneficiary_amount?: number | null
          city?: string | null
          city_key?: string | null
          confirmed_at?: string | null
          confirmed_by?: string | null
          country_id: string
          created_at?: string
          currency: string
          declared_at?: string | null
          event_id?: string | null
          help_request_id?: string | null
          id?: string
          idempotency_key?: string | null
          note?: string | null
          platform_amount?: number | null
          platform_fee_bps?: number | null
          registration_id?: string | null
          rejected_at?: string | null
          rejected_by?: string | null
          rejection_reason?: string | null
          source_type?: string | null
          status?: string
          user_id: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          amount?: number
          beneficiary_amount?: number | null
          city?: string | null
          city_key?: string | null
          confirmed_at?: string | null
          confirmed_by?: string | null
          country_id?: string
          created_at?: string
          currency?: string
          declared_at?: string | null
          event_id?: string | null
          help_request_id?: string | null
          id?: string
          idempotency_key?: string | null
          note?: string | null
          platform_amount?: number | null
          platform_fee_bps?: number | null
          registration_id?: string | null
          rejected_at?: string | null
          rejected_by?: string | null
          rejection_reason?: string | null
          source_type?: string | null
          status?: string
          user_id?: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "community_contributions_confirmed_by_fkey"
            columns: ["confirmed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_contributions_confirmed_by_fkey"
            columns: ["confirmed_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_contributions_currency_fkey"
            columns: ["currency"]
            isOneToOne: false
            referencedRelation: "financial_currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "community_contributions_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_contributions_help_request_id_fkey"
            columns: ["help_request_id"]
            isOneToOne: false
            referencedRelation: "community_help_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_contributions_registration_id_fkey"
            columns: ["registration_id"]
            isOneToOne: false
            referencedRelation: "event_participants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_contributions_rejected_by_fkey"
            columns: ["rejected_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_contributions_rejected_by_fkey"
            columns: ["rejected_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_contributions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_contributions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_contributions_voided_by_fkey"
            columns: ["voided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_contributions_voided_by_fkey"
            columns: ["voided_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      community_groups: {
        Row: {
          banner_url: string | null
          category: string | null
          color: string | null
          community_id: string | null
          country_code: string | null
          host_country_code: string | null
          origin_country_code: string | null
          created_at: string | null
          created_by: string | null
          description: string | null
          flag: string | null
          id: string
          member_count: number | null
          members_count: number | null
          name: string | null
        }
        Insert: {
          banner_url?: string | null
          category?: string | null
          color?: string | null
          community_id?: string | null
          country_code?: string | null
          host_country_code?: string | null
          origin_country_code?: string | null
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          flag?: string | null
          id?: string
          member_count?: number | null
          members_count?: number | null
          name?: string | null
        }
        Update: {
          banner_url?: string | null
          category?: string | null
          color?: string | null
          community_id?: string | null
          country_code?: string | null
          host_country_code?: string | null
          origin_country_code?: string | null
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          flag?: string | null
          id?: string
          member_count?: number | null
          members_count?: number | null
          name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "community_groups_community_id_fkey"
            columns: ["community_id"]
            isOneToOne: false
            referencedRelation: "communities"
            referencedColumns: ["id"]
          },
        ]
      }
      community_help_currency_limits: {
        Row: {
          currency: string
          max_target_amount: number
          min_target_amount: number
          updated_at: string
        }
        Insert: {
          currency: string
          max_target_amount: number
          min_target_amount: number
          updated_at?: string
        }
        Update: {
          currency?: string
          max_target_amount?: number
          min_target_amount?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_help_currency_limits_currency_fkey"
            columns: ["currency"]
            isOneToOne: true
            referencedRelation: "financial_currencies"
            referencedColumns: ["code"]
          },
        ]
      }
      community_help_requests: {
        Row: {
          category: string
          category_other: string | null
          closed_at: string | null
          community_id: string
          created_at: string
          currency: string
          delete_reason: string | null
          deleted_at: string | null
          deleted_by: string | null
          description: string
          fulfillment_stage: string
          fulfillment_stage_updated_at: string | null
          id: string
          leader_note: string | null
          local_chapter_id: string | null
          objective: string
          rejection_reason: string | null
          requester_id: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          submitted_at: string | null
          suspension_reason: string | null
          target_amount: number
          title: string
          updated_at: string
        }
        Insert: {
          category: string
          category_other?: string | null
          closed_at?: string | null
          community_id: string
          created_at?: string
          currency: string
          delete_reason?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          description: string
          fulfillment_stage?: string
          fulfillment_stage_updated_at?: string | null
          id?: string
          leader_note?: string | null
          local_chapter_id?: string | null
          objective: string
          rejection_reason?: string | null
          requester_id: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          submitted_at?: string | null
          suspension_reason?: string | null
          target_amount: number
          title: string
          updated_at?: string
        }
        Update: {
          category?: string
          category_other?: string | null
          closed_at?: string | null
          community_id?: string
          created_at?: string
          currency?: string
          delete_reason?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          description?: string
          fulfillment_stage?: string
          fulfillment_stage_updated_at?: string | null
          id?: string
          leader_note?: string | null
          local_chapter_id?: string | null
          objective?: string
          rejection_reason?: string | null
          requester_id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          submitted_at?: string | null
          suspension_reason?: string | null
          target_amount?: number
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_help_requests_chapter_fk"
            columns: ["local_chapter_id", "community_id"]
            isOneToOne: false
            referencedRelation: "community_local_chapters"
            referencedColumns: ["id", "community_id"]
          },
          {
            foreignKeyName: "community_help_requests_community_id_fkey"
            columns: ["community_id"]
            isOneToOne: false
            referencedRelation: "communities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_help_requests_currency_fkey"
            columns: ["currency"]
            isOneToOne: false
            referencedRelation: "financial_currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "community_help_requests_deleted_by_fkey"
            columns: ["deleted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_help_requests_deleted_by_fkey"
            columns: ["deleted_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_help_requests_requester_id_fkey"
            columns: ["requester_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_help_requests_requester_id_fkey"
            columns: ["requester_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_help_requests_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_help_requests_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      community_help_settings: {
        Row: {
          creation_cooldown_hours: number
          default_max_target: number
          default_min_target: number
          id: number
          max_active_requests_per_member: number
          platform_fee_bps: number
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          creation_cooldown_hours?: number
          default_max_target?: number
          default_min_target?: number
          id?: number
          max_active_requests_per_member?: number
          platform_fee_bps?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          creation_cooldown_hours?: number
          default_max_target?: number
          default_min_target?: number
          id?: number
          max_active_requests_per_member?: number
          platform_fee_bps?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "community_help_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_help_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      community_incident_updates: {
        Row: {
          author_id: string | null
          created_at: string
          id: number
          incident_id: string
          new_status: string | null
          note: string | null
          previous_status: string | null
        }
        Insert: {
          author_id?: string | null
          created_at?: string
          id?: never
          incident_id: string
          new_status?: string | null
          note?: string | null
          previous_status?: string | null
        }
        Update: {
          author_id?: string | null
          created_at?: string
          id?: never
          incident_id?: string
          new_status?: string | null
          note?: string | null
          previous_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "community_incident_updates_incident_id_fkey"
            columns: ["incident_id"]
            isOneToOne: false
            referencedRelation: "community_incidents"
            referencedColumns: ["id"]
          },
        ]
      }
      community_incidents: {
        Row: {
          category: string
          city: string | null
          city_key: string | null
          country_id: string
          created_at: string
          description: string
          event_id: string | null
          evidence: Json
          id: string
          reported_by: string | null
          resolution: string | null
          resolved_at: string | null
          resolved_by: string | null
          severity: string
          status: string
          subject_user_id: string | null
          title: string
          updated_at: string
        }
        Insert: {
          category: string
          city?: string | null
          city_key?: string | null
          country_id: string
          created_at?: string
          description: string
          event_id?: string | null
          evidence?: Json
          id?: string
          reported_by?: string | null
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          severity?: string
          status?: string
          subject_user_id?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          category?: string
          city?: string | null
          city_key?: string | null
          country_id?: string
          created_at?: string
          description?: string
          event_id?: string | null
          evidence?: Json
          id?: string
          reported_by?: string | null
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          severity?: string
          status?: string
          subject_user_id?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_incidents_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_incidents_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_incidents_reported_by_fkey"
            columns: ["reported_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_incidents_reported_by_fkey"
            columns: ["reported_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_incidents_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_incidents_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_incidents_subject_user_id_fkey"
            columns: ["subject_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_incidents_subject_user_id_fkey"
            columns: ["subject_user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      community_local_chapters: {
        Row: {
          city: string
          city_key: string | null
          community_id: string
          created_at: string
          id: string
          status: string
          updated_at: string
        }
        Insert: {
          city: string
          city_key?: string | null
          community_id: string
          created_at?: string
          id?: string
          status?: string
          updated_at?: string
        }
        Update: {
          city?: string
          city_key?: string | null
          community_id?: string
          created_at?: string
          id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_local_chapters_community_id_fkey"
            columns: ["community_id"]
            isOneToOne: false
            referencedRelation: "communities"
            referencedColumns: ["id"]
          },
        ]
      }
      community_member_status: {
        Row: {
          city: string | null
          city_key: string | null
          country_id: string | null
          expires_at: string | null
          reason: string | null
          set_at: string
          set_by: string | null
          status: string
          user_id: string
        }
        Insert: {
          city?: string | null
          city_key?: string | null
          country_id?: string | null
          expires_at?: string | null
          reason?: string | null
          set_at?: string
          set_by?: string | null
          status?: string
          user_id: string
        }
        Update: {
          city?: string | null
          city_key?: string | null
          country_id?: string | null
          expires_at?: string | null
          reason?: string | null
          set_at?: string
          set_by?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_member_status_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_member_status_set_by_fkey"
            columns: ["set_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_member_status_set_by_fkey"
            columns: ["set_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_member_status_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_member_status_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      community_rate_limits: {
        Row: {
          action: string
          actor_id: string
          hits: number
          window_start: string
        }
        Insert: {
          action: string
          actor_id: string
          hits?: number
          window_start: string
        }
        Update: {
          action?: string
          actor_id?: string
          hits?: number
          window_start?: string
        }
        Relationships: []
      }
      community_reports: {
        Row: {
          challenges: string | null
          city: string | null
          city_key: string | null
          country_id: string
          created_at: string
          created_by: string | null
          event_id: string | null
          feedback: string | null
          id: string
          needs: string | null
          period_end: string | null
          period_start: string | null
          priorities: string | null
          problems: string | null
          recommendations: string | null
          report_type: string
          stats: Json
          status: string
          submitted_at: string | null
          title: string
          updated_at: string
        }
        Insert: {
          challenges?: string | null
          city?: string | null
          city_key?: string | null
          country_id: string
          created_at?: string
          created_by?: string | null
          event_id?: string | null
          feedback?: string | null
          id?: string
          needs?: string | null
          period_end?: string | null
          period_start?: string | null
          priorities?: string | null
          problems?: string | null
          recommendations?: string | null
          report_type: string
          stats?: Json
          status?: string
          submitted_at?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          challenges?: string | null
          city?: string | null
          city_key?: string | null
          country_id?: string
          created_at?: string
          created_by?: string | null
          event_id?: string | null
          feedback?: string | null
          id?: string
          needs?: string | null
          period_end?: string | null
          period_start?: string | null
          priorities?: string | null
          problems?: string | null
          recommendations?: string | null
          report_type?: string
          stats?: Json
          status?: string
          submitted_at?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_reports_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_reports_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_reports_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_reports_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      community_role_assignments: {
        Row: {
          assigned_at: string
          assigned_by: string | null
          city: string | null
          city_key: string | null
          country_id: string | null
          event_id: string | null
          expires_at: string | null
          id: string
          metadata: Json
          revoked_at: string | null
          revoked_by: string | null
          role: string
          status: string
          user_id: string
        }
        Insert: {
          assigned_at?: string
          assigned_by?: string | null
          city?: string | null
          city_key?: string | null
          country_id?: string | null
          event_id?: string | null
          expires_at?: string | null
          id?: string
          metadata?: Json
          revoked_at?: string | null
          revoked_by?: string | null
          role: string
          status?: string
          user_id: string
        }
        Update: {
          assigned_at?: string
          assigned_by?: string | null
          city?: string | null
          city_key?: string | null
          country_id?: string | null
          event_id?: string | null
          expires_at?: string | null
          id?: string
          metadata?: Json
          revoked_at?: string | null
          revoked_by?: string | null
          role?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_role_assignments_assigned_by_fkey"
            columns: ["assigned_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_role_assignments_assigned_by_fkey"
            columns: ["assigned_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_role_assignments_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_role_assignments_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_role_assignments_revoked_by_fkey"
            columns: ["revoked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_role_assignments_revoked_by_fkey"
            columns: ["revoked_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_role_assignments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_role_assignments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      compliance_demands: {
        Row: {
          accuracy_meters: number | null
          client_country: string | null
          client_ip: string | null
          demand_type: string
          evidence_path: string | null
          fulfilled_at: string | null
          id: string
          latitude: number | null
          longitude: number | null
          reason: string | null
          requested_at: string
          requested_by: string | null
          status: string
          user_agent: string | null
          user_id: string
        }
        Insert: {
          accuracy_meters?: number | null
          client_country?: string | null
          client_ip?: string | null
          demand_type: string
          evidence_path?: string | null
          fulfilled_at?: string | null
          id?: string
          latitude?: number | null
          longitude?: number | null
          reason?: string | null
          requested_at?: string
          requested_by?: string | null
          status?: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          accuracy_meters?: number | null
          client_country?: string | null
          client_ip?: string | null
          demand_type?: string
          evidence_path?: string | null
          fulfilled_at?: string | null
          id?: string
          latitude?: number | null
          longitude?: number | null
          reason?: string | null
          requested_at?: string
          requested_by?: string | null
          status?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "compliance_demands_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compliance_demands_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compliance_demands_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compliance_demands_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      continents: {
        Row: {
          id: string
          name: string
        }
        Insert: {
          id: string
          name: string
        }
        Update: {
          id?: string
          name?: string
        }
        Relationships: []
      }
      countries: {
        Row: {
          continent_id: string | null
          id: string
          name: string
        }
        Insert: {
          continent_id?: string | null
          id: string
          name: string
        }
        Update: {
          continent_id?: string | null
          id?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_continent"
            columns: ["continent_id"]
            isOneToOne: false
            referencedRelation: "continents"
            referencedColumns: ["id"]
          },
        ]
      }
      cover_ads: {
        Row: {
          created_at: string | null
          duration_days: number | null
          id: string
          image_url: string
          link: string | null
          public_id: string | null
          status: string | null
          user_id: string | null
        }
        Insert: {
          created_at?: string | null
          duration_days?: number | null
          id?: string
          image_url: string
          link?: string | null
          public_id?: string | null
          status?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          duration_days?: number | null
          id?: string
          image_url?: string
          link?: string | null
          public_id?: string | null
          status?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      dating_likes: {
        Row: {
          created_at: string
          liked_id: string
          liker_id: string
        }
        Insert: {
          created_at?: string
          liked_id: string
          liker_id: string
        }
        Update: {
          created_at?: string
          liked_id?: string
          liker_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dating_likes_liked_id_fkey"
            columns: ["liked_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dating_likes_liked_id_fkey"
            columns: ["liked_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dating_likes_liker_id_fkey"
            columns: ["liker_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dating_likes_liker_id_fkey"
            columns: ["liker_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      dating_profiles: {
        Row: {
          created_at: string
          instagram: string | null
          interests: string[]
          looking_for: string
          participating: boolean
          updated_at: string
          user_id: string
          whatsapp: string | null
        }
        Insert: {
          created_at?: string
          instagram?: string | null
          interests?: string[]
          looking_for?: string
          participating?: boolean
          updated_at?: string
          user_id: string
          whatsapp?: string | null
        }
        Update: {
          created_at?: string
          instagram?: string | null
          interests?: string[]
          looking_for?: string
          participating?: boolean
          updated_at?: string
          user_id?: string
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "dating_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dating_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      direct_messages: {
        Row: {
          accommodation_id: string | null
          business_id: string | null
          content: string
          created_at: string
          id: string
          is_read: boolean | null
          receiver_id: string
          sender_id: string
          story_id: string | null
          story_preview_url: string | null
        }
        Insert: {
          accommodation_id?: string | null
          business_id?: string | null
          content: string
          created_at?: string
          id?: string
          is_read?: boolean | null
          receiver_id: string
          sender_id: string
          story_id?: string | null
          story_preview_url?: string | null
        }
        Update: {
          accommodation_id?: string | null
          business_id?: string | null
          content?: string
          created_at?: string
          id?: string
          is_read?: boolean | null
          receiver_id?: string
          sender_id?: string
          story_id?: string | null
          story_preview_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "direct_messages_accommodation_id_fkey"
            columns: ["accommodation_id"]
            isOneToOne: false
            referencedRelation: "accommodations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "direct_messages_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "direct_messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "direct_messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "direct_messages_story_id_fkey"
            columns: ["story_id"]
            isOneToOne: false
            referencedRelation: "turismo_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_shifts: {
        Row: {
          closed_at: string | null
          created_at: string
          employee_id: string
          id: string
          opened_at: string
          status: string
          summary: Json | null
        }
        Insert: {
          closed_at?: string | null
          created_at?: string
          employee_id: string
          id?: string
          opened_at?: string
          status?: string
          summary?: Json | null
        }
        Update: {
          closed_at?: string | null
          created_at?: string
          employee_id?: string
          id?: string
          opened_at?: string
          status?: string
          summary?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "employee_shifts_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_shifts_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      event_participants: {
        Row: {
          checkin_at: string | null
          checkin_by: string | null
          contribution_declared: number | null
          event_id: string
          id: string
          qr_code: string
          registered_at: string
          status: string
          user_id: string
        }
        Insert: {
          checkin_at?: string | null
          checkin_by?: string | null
          contribution_declared?: number | null
          event_id: string
          id?: string
          qr_code?: string
          registered_at?: string
          status?: string
          user_id: string
        }
        Update: {
          checkin_at?: string | null
          checkin_by?: string | null
          contribution_declared?: number | null
          event_id?: string
          id?: string
          qr_code?: string
          registered_at?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_participants_checkin_by_fkey"
            columns: ["checkin_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_participants_checkin_by_fkey"
            columns: ["checkin_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_participants_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_participants_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_participants_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      events: {
        Row: {
          address: string | null
          category: string
          city: string
          contribution_currency: string | null
          contribution_minimum: number | null
          contributions_enabled: boolean
          country_id: string
          created_at: string
          description: string | null
          end_time: string | null
          event_date: string
          id: string
          max_participants: number | null
          organizer_id: string
          participant_count: number
          start_time: string
          timezone: string | null
          title: string
          venue_name: string | null
        }
        Insert: {
          address?: string | null
          category: string
          city: string
          contribution_currency?: string | null
          contribution_minimum?: number | null
          contributions_enabled?: boolean
          country_id: string
          created_at?: string
          description?: string | null
          end_time?: string | null
          event_date: string
          id?: string
          max_participants?: number | null
          organizer_id: string
          participant_count?: number
          start_time: string
          timezone?: string | null
          title: string
          venue_name?: string | null
        }
        Update: {
          address?: string | null
          category?: string
          city?: string
          contribution_currency?: string | null
          contribution_minimum?: number | null
          contributions_enabled?: boolean
          country_id?: string
          created_at?: string
          description?: string | null
          end_time?: string | null
          event_date?: string
          id?: string
          max_participants?: number | null
          organizer_id?: string
          participant_count?: number
          start_time?: string
          timezone?: string | null
          title?: string
          venue_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "events_contribution_currency_fkey"
            columns: ["contribution_currency"]
            isOneToOne: false
            referencedRelation: "financial_currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "events_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_organizer_id_fkey"
            columns: ["organizer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_organizer_id_fkey"
            columns: ["organizer_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      financial_audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          actor_role: string | null
          created_at: string
          entity_id: string | null
          entity_type: string
          id: number
          ip_address: string | null
          metadata: Json
          user_agent: string | null
        }
        Insert: {
          action: string
          actor_id?: string | null
          actor_role?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type: string
          id?: never
          ip_address?: string | null
          metadata?: Json
          user_agent?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_role?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string
          id?: never
          ip_address?: string | null
          metadata?: Json
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "financial_audit_logs_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_audit_logs_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      financial_categories: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          description: string | null
          entity_type: string | null
          id: string
          is_active: boolean
          is_recurring: boolean
          name_en: string
          name_pt: string
          sort_order: number
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          entity_type?: string | null
          id?: string
          is_active?: boolean
          is_recurring?: boolean
          name_en: string
          name_pt: string
          sort_order?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          entity_type?: string | null
          id?: string
          is_active?: boolean
          is_recurring?: boolean
          name_en?: string
          name_pt?: string
          sort_order?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "financial_categories_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_categories_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_categories_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_categories_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      financial_currencies: {
        Row: {
          code: string
          is_active: boolean
          minor_units: number
          name: string
          sort_order: number
          symbol: string | null
        }
        Insert: {
          code: string
          is_active?: boolean
          minor_units?: number
          name: string
          sort_order?: number
          symbol?: string | null
        }
        Update: {
          code?: string
          is_active?: boolean
          minor_units?: number
          name?: string
          sort_order?: number
          symbol?: string | null
        }
        Relationships: []
      }
      financial_exchange_rates: {
        Row: {
          base_currency: string
          created_at: string
          created_by: string | null
          effective_from: string
          id: string
          provider_name: string | null
          quote_currency: string
          rate: number
          source: string
        }
        Insert: {
          base_currency: string
          created_at?: string
          created_by?: string | null
          effective_from?: string
          id?: string
          provider_name?: string | null
          quote_currency?: string
          rate: number
          source?: string
        }
        Update: {
          base_currency?: string
          created_at?: string
          created_by?: string | null
          effective_from?: string
          id?: string
          provider_name?: string | null
          quote_currency?: string
          rate?: number
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "financial_exchange_rates_base_currency_fkey"
            columns: ["base_currency"]
            isOneToOne: false
            referencedRelation: "financial_currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "financial_exchange_rates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_exchange_rates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_exchange_rates_quote_currency_fkey"
            columns: ["quote_currency"]
            isOneToOne: false
            referencedRelation: "financial_currencies"
            referencedColumns: ["code"]
          },
        ]
      }
      financial_pricing_plans: {
        Row: {
          amount: number
          billing_interval: string
          category_id: string
          created_at: string
          created_by: string | null
          currency: string
          deactivated_at: string | null
          deactivated_by: string | null
          effective_from: string
          grace_days: number
          id: string
          is_active: boolean
          name: string
          supersedes_id: string | null
          updated_at: string
          updated_by: string | null
          version: number
        }
        Insert: {
          amount: number
          billing_interval?: string
          category_id: string
          created_at?: string
          created_by?: string | null
          currency: string
          deactivated_at?: string | null
          deactivated_by?: string | null
          effective_from?: string
          grace_days?: number
          id?: string
          is_active?: boolean
          name: string
          supersedes_id?: string | null
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          amount?: number
          billing_interval?: string
          category_id?: string
          created_at?: string
          created_by?: string | null
          currency?: string
          deactivated_at?: string | null
          deactivated_by?: string | null
          effective_from?: string
          grace_days?: number
          id?: string
          is_active?: boolean
          name?: string
          supersedes_id?: string | null
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "financial_pricing_plans_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "financial_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_pricing_plans_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_pricing_plans_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_pricing_plans_currency_fkey"
            columns: ["currency"]
            isOneToOne: false
            referencedRelation: "financial_currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "financial_pricing_plans_deactivated_by_fkey"
            columns: ["deactivated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_pricing_plans_deactivated_by_fkey"
            columns: ["deactivated_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_pricing_plans_supersedes_id_fkey"
            columns: ["supersedes_id"]
            isOneToOne: false
            referencedRelation: "financial_pricing_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_pricing_plans_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_pricing_plans_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      financial_reporting_periods: {
        Row: {
          closed_at: string | null
          closed_by: string | null
          created_at: string
          ends_at: string | null
          id: string
          name: string
          opened_by: string | null
          period_type: string
          reason: string | null
          starts_at: string
          status: string
        }
        Insert: {
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          ends_at?: string | null
          id?: string
          name: string
          opened_by?: string | null
          period_type?: string
          reason?: string | null
          starts_at: string
          status?: string
        }
        Update: {
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          ends_at?: string | null
          id?: string
          name?: string
          opened_by?: string | null
          period_type?: string
          reason?: string | null
          starts_at?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "financial_reporting_periods_closed_by_fkey"
            columns: ["closed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_reporting_periods_closed_by_fkey"
            columns: ["closed_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_reporting_periods_opened_by_fkey"
            columns: ["opened_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_reporting_periods_opened_by_fkey"
            columns: ["opened_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      financial_transactions: {
        Row: {
          amount_original: number
          amount_usd: number
          approval_action: string | null
          business_id: string | null
          category_id: string
          created_at: string
          created_by: string | null
          currency: string
          description: string | null
          direction: number
          employee_id: string | null
          entity_id: string | null
          entity_type: string | null
          exchange_rate: number
          exchange_rate_at: string | null
          exchange_rate_source: string
          id: string
          idempotency_key: string
          kind: string
          metadata: Json
          occurred_at: string
          period_id: string | null
          pricing_plan_id: string | null
          reverses_transaction_id: string | null
          settles_transaction_id: string | null
          subject_user_id: string | null
        }
        Insert: {
          amount_original: number
          amount_usd: number
          approval_action?: string | null
          business_id?: string | null
          category_id: string
          created_at?: string
          created_by?: string | null
          currency: string
          description?: string | null
          direction: number
          employee_id?: string | null
          entity_id?: string | null
          entity_type?: string | null
          exchange_rate: number
          exchange_rate_at?: string | null
          exchange_rate_source?: string
          id?: string
          idempotency_key: string
          kind: string
          metadata?: Json
          occurred_at?: string
          period_id?: string | null
          pricing_plan_id?: string | null
          reverses_transaction_id?: string | null
          settles_transaction_id?: string | null
          subject_user_id?: string | null
        }
        Update: {
          amount_original?: number
          amount_usd?: number
          approval_action?: string | null
          business_id?: string | null
          category_id?: string
          created_at?: string
          created_by?: string | null
          currency?: string
          description?: string | null
          direction?: number
          employee_id?: string | null
          entity_id?: string | null
          entity_type?: string | null
          exchange_rate?: number
          exchange_rate_at?: string | null
          exchange_rate_source?: string
          id?: string
          idempotency_key?: string
          kind?: string
          metadata?: Json
          occurred_at?: string
          period_id?: string | null
          pricing_plan_id?: string | null
          reverses_transaction_id?: string | null
          settles_transaction_id?: string | null
          subject_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "financial_transactions_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_transactions_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "financial_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_transactions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_transactions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_transactions_currency_fkey"
            columns: ["currency"]
            isOneToOne: false
            referencedRelation: "financial_currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "financial_transactions_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_transactions_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_transactions_period_id_fkey"
            columns: ["period_id"]
            isOneToOne: false
            referencedRelation: "financial_reporting_periods"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_transactions_pricing_plan_id_fkey"
            columns: ["pricing_plan_id"]
            isOneToOne: false
            referencedRelation: "financial_pricing_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_transactions_reverses_transaction_id_fkey"
            columns: ["reverses_transaction_id"]
            isOneToOne: false
            referencedRelation: "financial_charge_status"
            referencedColumns: ["charge_id"]
          },
          {
            foreignKeyName: "financial_transactions_reverses_transaction_id_fkey"
            columns: ["reverses_transaction_id"]
            isOneToOne: false
            referencedRelation: "financial_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_transactions_settles_transaction_id_fkey"
            columns: ["settles_transaction_id"]
            isOneToOne: false
            referencedRelation: "financial_charge_status"
            referencedColumns: ["charge_id"]
          },
          {
            foreignKeyName: "financial_transactions_settles_transaction_id_fkey"
            columns: ["settles_transaction_id"]
            isOneToOne: false
            referencedRelation: "financial_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_transactions_subject_user_id_fkey"
            columns: ["subject_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_transactions_subject_user_id_fkey"
            columns: ["subject_user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      geo_pin_reactions: {
        Row: {
          created_at: string
          id: string
          pin_id: string
          reaction: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          pin_id: string
          reaction: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          pin_id?: string
          reaction?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "geo_pin_reactions_pin_id_fkey"
            columns: ["pin_id"]
            isOneToOne: false
            referencedRelation: "geo_pins"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "geo_pin_reactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "geo_pin_reactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      geo_pins: {
        Row: {
          accuracy: number | null
          altitude: number | null
          anchor_id: string | null
          category: string
          created_at: string
          expires_at: string | null
          geom: unknown
          heading: number | null
          id: string
          latitude: number
          longitude: number
          message: string | null
          pitch: number | null
          roll: number | null
          title: string
          tracking_mode: string
          updated_at: string
          user_id: string
          visibility: string
        }
        Insert: {
          accuracy?: number | null
          altitude?: number | null
          anchor_id?: string | null
          category: string
          created_at?: string
          expires_at?: string | null
          geom?: unknown
          heading?: number | null
          id?: string
          latitude: number
          longitude: number
          message?: string | null
          pitch?: number | null
          roll?: number | null
          title: string
          tracking_mode: string
          updated_at?: string
          user_id: string
          visibility?: string
        }
        Update: {
          accuracy?: number | null
          altitude?: number | null
          anchor_id?: string | null
          category?: string
          created_at?: string
          expires_at?: string | null
          geom?: unknown
          heading?: number | null
          id?: string
          latitude?: number
          longitude?: number
          message?: string | null
          pitch?: number | null
          roll?: number | null
          title?: string
          tracking_mode?: string
          updated_at?: string
          user_id?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "geo_pins_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "geo_pins_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      group_members: {
        Row: {
          group_id: string
          id: string
          joined_at: string | null
          notifications: boolean
          role: string | null
          user_id: string
        }
        Insert: {
          group_id: string
          id?: string
          joined_at?: string | null
          notifications?: boolean
          role?: string | null
          user_id: string
        }
        Update: {
          group_id?: string
          id?: string
          joined_at?: string | null
          notifications?: boolean
          role?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_members_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "community_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      group_topics: {
        Row: {
          color: string | null
          created_at: string | null
          created_by: string
          deleted_at: string | null
          expires_at: string
          group_id: string
          id: string
          name: string
        }
        Insert: {
          color?: string | null
          created_at?: string | null
          created_by: string
          deleted_at?: string | null
          expires_at: string
          group_id: string
          id?: string
          name: string
        }
        Update: {
          color?: string | null
          created_at?: string | null
          created_by?: string
          deleted_at?: string | null
          expires_at?: string
          group_id?: string
          id?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_topics_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_topics_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_topics_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "community_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      interactive_menus: {
        Row: {
          admin_message: string | null
          business_id: string
          checklist: string[] | null
          color: string | null
          description: string | null
          id: string
          immigration_features: Json | null
          moderated_at: string | null
          moderated_by: string | null
          status: string
          updated_at: string | null
        }
        Insert: {
          admin_message?: string | null
          business_id: string
          checklist?: string[] | null
          color?: string | null
          description?: string | null
          id?: string
          immigration_features?: Json | null
          moderated_at?: string | null
          moderated_by?: string | null
          status?: string
          updated_at?: string | null
        }
        Update: {
          admin_message?: string | null
          business_id?: string
          checklist?: string[] | null
          color?: string | null
          description?: string | null
          id?: string
          immigration_features?: Json | null
          moderated_at?: string | null
          moderated_by?: string | null
          status?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "interactive_menus_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      jobs: {
        Row: {
          author_id: string | null
          country: string
          created_at: string | null
          description: string
          id: string
          location: string
          title: string
        }
        Insert: {
          author_id?: string | null
          country: string
          created_at?: string | null
          description: string
          id?: string
          location: string
          title: string
        }
        Update: {
          author_id?: string | null
          country?: string
          created_at?: string | null
          description?: string
          id?: string
          location?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "jobs_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      journey_ai_instruction_usage: {
        Row: {
          ai_feature: string
          created_at: string
          id: string
          instruction_id: string | null
          instruction_title: string
        }
        Insert: {
          ai_feature: string
          created_at?: string
          id?: string
          instruction_id?: string | null
          instruction_title: string
        }
        Update: {
          ai_feature?: string
          created_at?: string
          id?: string
          instruction_id?: string | null
          instruction_title?: string
        }
        Relationships: [
          {
            foreignKeyName: "journey_ai_instruction_usage_instruction_id_fkey"
            columns: ["instruction_id"]
            isOneToOne: false
            referencedRelation: "journey_ai_instructions"
            referencedColumns: ["id"]
          },
        ]
      }
      journey_ai_instructions: {
        Row: {
          category: string
          content: string
          content_tsv: unknown
          created_at: string | null
          id: string
          is_active: boolean | null
          metadata: Json | null
          title: string
          updated_at: string | null
        }
        Insert: {
          category?: string
          content: string
          content_tsv?: unknown
          created_at?: string | null
          id?: string
          is_active?: boolean | null
          metadata?: Json | null
          title: string
          updated_at?: string | null
        }
        Update: {
          category?: string
          content?: string
          content_tsv?: unknown
          created_at?: string | null
          id?: string
          is_active?: boolean | null
          metadata?: Json | null
          title?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      journey_ai_outputs: {
        Row: {
          discovery_chat_messages: Json
          discovery_completed_at: string | null
          discovery_plan: string | null
          interview_chat_messages: Json
          interview_chat_mode: string
          interview_chat_role: string
          interview_prep_content: string | null
          situation_analysis: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          discovery_chat_messages?: Json
          discovery_completed_at?: string | null
          discovery_plan?: string | null
          interview_chat_messages?: Json
          interview_chat_mode?: string
          interview_chat_role?: string
          interview_prep_content?: string | null
          situation_analysis?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          discovery_chat_messages?: Json
          discovery_completed_at?: string | null
          discovery_plan?: string | null
          interview_chat_messages?: Json
          interview_chat_mode?: string
          interview_chat_role?: string
          interview_prep_content?: string | null
          situation_analysis?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      journey_arrival_checklist: {
        Row: {
          created_at: string
          id: string
          is_completed: boolean | null
          step: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          is_completed?: boolean | null
          step: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          is_completed?: boolean | null
          step?: string
          user_id?: string
        }
        Relationships: []
      }
      journey_chat_starred_messages: {
        Row: {
          created_at: string | null
          id: string
          message_id: string
          user_id: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          message_id: string
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          message_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "journey_chat_starred_messages_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "journey_chat_starred_messages_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      journey_courses: {
        Row: {
          created_at: string
          end_date: string | null
          id: string
          institution: string | null
          name: string
          start_date: string | null
          status: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          end_date?: string | null
          id?: string
          institution?: string | null
          name: string
          start_date?: string | null
          status?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          end_date?: string | null
          id?: string
          institution?: string | null
          name?: string
          start_date?: string | null
          status?: string | null
          user_id?: string
        }
        Relationships: []
      }
      journey_discovery_messages: {
        Row: {
          content: string
          created_at: string
          id: number
          role: string
          user_id: string
        }
        Insert: {
          content: string
          created_at?: string
          id?: never
          role: string
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: never
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "journey_discovery_messages_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "journey_discovery_messages_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      journey_document_reminders: {
        Row: {
          last_reminded_at: string
          user_id: string
        }
        Insert: {
          last_reminded_at?: string
          user_id: string
        }
        Update: {
          last_reminded_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "journey_document_reminders_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "journey_document_reminders_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      journey_documents: {
        Row: {
          ai_feedback: Json | null
          ai_review_id: string | null
          ai_suggestions: Json | null
          ai_verified: boolean
          analysis_result: string | null
          created_at: string
          description: string | null
          id: string
          image_url: string | null
          is_completed: boolean | null
          is_pinned: boolean
          level: number
          status: string | null
          storage_key: string | null
          title: string
          user_id: string
        }
        Insert: {
          ai_feedback?: Json | null
          ai_review_id?: string | null
          ai_suggestions?: Json | null
          ai_verified?: boolean
          analysis_result?: string | null
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string | null
          is_completed?: boolean | null
          is_pinned?: boolean
          level: number
          status?: string | null
          storage_key?: string | null
          title: string
          user_id: string
        }
        Update: {
          ai_feedback?: Json | null
          ai_review_id?: string | null
          ai_suggestions?: Json | null
          ai_verified?: boolean
          analysis_result?: string | null
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string | null
          is_completed?: boolean | null
          is_pinned?: boolean
          level?: number
          status?: string | null
          storage_key?: string | null
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      journey_emergency_contacts: {
        Row: {
          created_at: string
          id: string
          name: string
          phone: string
          type: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          phone: string
          type?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          phone?: string
          type?: string | null
          user_id?: string
        }
        Relationships: []
      }
      journey_expenses: {
        Row: {
          amount: number
          category: string | null
          created_at: string
          currency: string | null
          date: string | null
          description: string
          id: string
          user_id: string
        }
        Insert: {
          amount: number
          category?: string | null
          created_at?: string
          currency?: string | null
          date?: string | null
          description: string
          id?: string
          user_id: string
        }
        Update: {
          amount?: number
          category?: string | null
          created_at?: string
          currency?: string | null
          date?: string | null
          description?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      journey_notes: {
        Row: {
          content: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          content?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          content?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      journey_packing_list: {
        Row: {
          category: string | null
          created_at: string
          id: string
          is_packed: boolean | null
          item: string
          user_id: string
        }
        Insert: {
          category?: string | null
          created_at?: string
          id?: string
          is_packed?: boolean | null
          item: string
          user_id: string
        }
        Update: {
          category?: string | null
          created_at?: string
          id?: string
          is_packed?: boolean | null
          item?: string
          user_id?: string
        }
        Relationships: []
      }
      journey_profiles: {
        Row: {
          budget_currency: string | null
          created_at: string
          current_city: string | null
          current_country: string | null
          current_job_title: string | null
          current_stage: string | null
          current_status: string | null
          date_of_birth: string | null
          destination_country: string | null
          education_level: string | null
          field_of_study: string | null
          financial_capacity: number | null
          full_name: string | null
          goal_type: string | null
          graduation_year: string | null
          has_been_in_destination_country: boolean | null
          has_job_offer_in_destination: boolean | null
          has_sponsor: boolean | null
          has_valid_visa: boolean | null
          id: string
          initial_budget: number | null
          institution_name: string | null
          legal_status: string | null
          marital_status: string | null
          monthly_income_range: string | null
          nationality: string | null
          number_of_dependents: number | null
          origin_country: string | null
          planning_stage: string | null
          previous_deportation: boolean | null
          previous_illegal_entry: boolean | null
          previous_visa_refusal: boolean | null
          professional_field: string | null
          purpose: string | null
          risk_level: string | null
          savings_range: string | null
          timeline: string | null
          travel_date: string | null
          updated_at: string
          visa_type: string | null
          years_of_experience: number | null
        }
        Insert: {
          budget_currency?: string | null
          created_at?: string
          current_city?: string | null
          current_country?: string | null
          current_job_title?: string | null
          current_stage?: string | null
          current_status?: string | null
          date_of_birth?: string | null
          destination_country?: string | null
          education_level?: string | null
          field_of_study?: string | null
          financial_capacity?: number | null
          full_name?: string | null
          goal_type?: string | null
          graduation_year?: string | null
          has_been_in_destination_country?: boolean | null
          has_job_offer_in_destination?: boolean | null
          has_sponsor?: boolean | null
          has_valid_visa?: boolean | null
          id: string
          initial_budget?: number | null
          institution_name?: string | null
          legal_status?: string | null
          marital_status?: string | null
          monthly_income_range?: string | null
          nationality?: string | null
          number_of_dependents?: number | null
          origin_country?: string | null
          planning_stage?: string | null
          previous_deportation?: boolean | null
          previous_illegal_entry?: boolean | null
          previous_visa_refusal?: boolean | null
          professional_field?: string | null
          purpose?: string | null
          risk_level?: string | null
          savings_range?: string | null
          timeline?: string | null
          travel_date?: string | null
          updated_at?: string
          visa_type?: string | null
          years_of_experience?: number | null
        }
        Update: {
          budget_currency?: string | null
          created_at?: string
          current_city?: string | null
          current_country?: string | null
          current_job_title?: string | null
          current_stage?: string | null
          current_status?: string | null
          date_of_birth?: string | null
          destination_country?: string | null
          education_level?: string | null
          field_of_study?: string | null
          financial_capacity?: number | null
          full_name?: string | null
          goal_type?: string | null
          graduation_year?: string | null
          has_been_in_destination_country?: boolean | null
          has_job_offer_in_destination?: boolean | null
          has_sponsor?: boolean | null
          has_valid_visa?: boolean | null
          id?: string
          initial_budget?: number | null
          institution_name?: string | null
          legal_status?: string | null
          marital_status?: string | null
          monthly_income_range?: string | null
          nationality?: string | null
          number_of_dependents?: number | null
          origin_country?: string | null
          planning_stage?: string | null
          previous_deportation?: boolean | null
          previous_illegal_entry?: boolean | null
          previous_visa_refusal?: boolean | null
          professional_field?: string | null
          purpose?: string | null
          risk_level?: string | null
          savings_range?: string | null
          timeline?: string | null
          travel_date?: string | null
          updated_at?: string
          visa_type?: string | null
          years_of_experience?: number | null
        }
        Relationships: []
      }
      journey_tasks: {
        Row: {
          created_at: string
          due_date: string | null
          id: string
          is_completed: boolean | null
          title: string
          user_id: string
        }
        Insert: {
          created_at?: string
          due_date?: string | null
          id?: string
          is_completed?: boolean | null
          title: string
          user_id: string
        }
        Update: {
          created_at?: string
          due_date?: string | null
          id?: string
          is_completed?: boolean | null
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      market_items: {
        Row: {
          brand: string | null
          category: string
          condition: string
          created_at: string
          created_by: string | null
          currency: string
          description: string
          id: string
          image: string
          imported_from: string | null
          is_digital: boolean
          is_imported: boolean
          local_contact: boolean
          location_city: string | null
          location_country: string | null
          name: string
          organization_id: string | null
          pickup_available: boolean
          price: number
          published_at: string | null
          rating: number | null
          sales_count: number
          seller_id: string
          shipping_options: Json
          status: string
          stock: number | null
          subcategory: string
          updated_at: string
        }
        Insert: {
          brand?: string | null
          category: string
          condition?: string
          created_at?: string
          created_by?: string | null
          currency?: string
          description: string
          id?: string
          image: string
          imported_from?: string | null
          is_digital?: boolean
          is_imported?: boolean
          local_contact?: boolean
          location_city?: string | null
          location_country?: string | null
          name: string
          organization_id?: string | null
          pickup_available?: boolean
          price: number
          published_at?: string | null
          rating?: number | null
          sales_count?: number
          seller_id: string
          shipping_options?: Json
          status?: string
          stock?: number | null
          subcategory: string
          updated_at?: string
        }
        Update: {
          brand?: string | null
          category?: string
          condition?: string
          created_at?: string
          created_by?: string | null
          currency?: string
          description?: string
          id?: string
          image?: string
          imported_from?: string | null
          is_digital?: boolean
          is_imported?: boolean
          local_contact?: boolean
          location_city?: string | null
          location_country?: string | null
          name?: string
          organization_id?: string | null
          pickup_available?: boolean
          price?: number
          published_at?: string | null
          rating?: number | null
          sales_count?: number
          seller_id?: string
          shipping_options?: Json
          status?: string
          stock?: number | null
          subcategory?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "market_items_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "market_items_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      market_purchases: {
        Row: {
          buyer_id: string
          cancel_reason: string | null
          contact_phone: string | null
          created_at: string
          delivery_country: string | null
          delivery_method: string | null
          id: string
          is_digital: boolean
          item_id: string | null
          item_name: string
          organization_id: string | null
          price_paid: number
          quantity: number
          seller_id: string
          shipping_address: string | null
          status: string
          status_changed_at: string
          tracking_code: string | null
          unit_price: number | null
          updated_at: string
        }
        Insert: {
          buyer_id: string
          cancel_reason?: string | null
          contact_phone?: string | null
          created_at?: string
          delivery_country?: string | null
          delivery_method?: string | null
          id?: string
          is_digital?: boolean
          item_id?: string | null
          item_name: string
          organization_id?: string | null
          price_paid: number
          quantity?: number
          seller_id: string
          shipping_address?: string | null
          status?: string
          status_changed_at?: string
          tracking_code?: string | null
          unit_price?: number | null
          updated_at?: string
        }
        Update: {
          buyer_id?: string
          cancel_reason?: string | null
          contact_phone?: string | null
          created_at?: string
          delivery_country?: string | null
          delivery_method?: string | null
          id?: string
          is_digital?: boolean
          item_id?: string | null
          item_name?: string
          organization_id?: string | null
          price_paid?: number
          quantity?: number
          seller_id?: string
          shipping_address?: string | null
          status?: string
          status_changed_at?: string
          tracking_code?: string | null
          unit_price?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "market_purchases_buyer_id_fkey"
            columns: ["buyer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "market_purchases_buyer_id_fkey"
            columns: ["buyer_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "market_purchases_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "market_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "market_purchases_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "market_purchases_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      market_wallets: {
        Row: {
          balance: number
          created_at: string
          free_coins_claimed_at: string | null
          id: string
          total_earned: number
          total_spent: number
          updated_at: string
        }
        Insert: {
          balance?: number
          created_at?: string
          free_coins_claimed_at?: string | null
          id: string
          total_earned?: number
          total_spent?: number
          updated_at?: string
        }
        Update: {
          balance?: number
          created_at?: string
          free_coins_claimed_at?: string | null
          id?: string
          total_earned?: number
          total_spent?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "market_wallets_id_fkey"
            columns: ["id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "market_wallets_id_fkey"
            columns: ["id"]
            isOneToOne: true
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      menu_packages: {
        Row: {
          benefits: string[] | null
          created_at: string | null
          currency: string
          description: string | null
          focus: string | null
          id: string
          menu_id: string
          name: string
          price: number
          type: string
        }
        Insert: {
          benefits?: string[] | null
          created_at?: string | null
          currency?: string
          description?: string | null
          focus?: string | null
          id?: string
          menu_id: string
          name: string
          price?: number
          type?: string
        }
        Update: {
          benefits?: string[] | null
          created_at?: string | null
          currency?: string
          description?: string | null
          focus?: string | null
          id?: string
          menu_id?: string
          name?: string
          price?: number
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "menu_packages_menu_id_fkey"
            columns: ["menu_id"]
            isOneToOne: false
            referencedRelation: "interactive_menus"
            referencedColumns: ["id"]
          },
        ]
      }
      menu_requests: {
        Row: {
          business_id: string
          created_at: string | null
          currency: string
          custom_service_ids: string[] | null
          id: string
          package_id: string | null
          service_id: string | null
          status: string | null
          total_price: number
          user_id: string
        }
        Insert: {
          business_id: string
          created_at?: string | null
          currency: string
          custom_service_ids?: string[] | null
          id?: string
          package_id?: string | null
          service_id?: string | null
          status?: string | null
          total_price: number
          user_id: string
        }
        Update: {
          business_id?: string
          created_at?: string | null
          currency?: string
          custom_service_ids?: string[] | null
          id?: string
          package_id?: string | null
          service_id?: string | null
          status?: string | null
          total_price?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "menu_requests_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "menu_requests_package_id_fkey"
            columns: ["package_id"]
            isOneToOne: false
            referencedRelation: "menu_packages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "menu_requests_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "menu_services"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "menu_requests_user_id_profiles_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "menu_requests_user_id_profiles_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      menu_services: {
        Row: {
          created_at: string | null
          currency: string
          description: string | null
          id: string
          includes: string[] | null
          menu_id: string
          name: string
          price: number
          requirements: string[] | null
          steps: string[] | null
          time: string | null
          urgency_level: string | null
        }
        Insert: {
          created_at?: string | null
          currency?: string
          description?: string | null
          id?: string
          includes?: string[] | null
          menu_id: string
          name: string
          price?: number
          requirements?: string[] | null
          steps?: string[] | null
          time?: string | null
          urgency_level?: string | null
        }
        Update: {
          created_at?: string | null
          currency?: string
          description?: string | null
          id?: string
          includes?: string[] | null
          menu_id?: string
          name?: string
          price?: number
          requirements?: string[] | null
          steps?: string[] | null
          time?: string | null
          urgency_level?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "menu_services_menu_id_fkey"
            columns: ["menu_id"]
            isOneToOne: false
            referencedRelation: "interactive_menus"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          body: string | null
          created_at: string | null
          group_id: string | null
          id: string
          image_url: string | null
          is_anonymous: boolean | null
          media_url: string | null
          reply_to: string | null
          sender_id: string | null
          text: string | null
          text_search: unknown
          topic_id: string | null
          type: string | null
          user_id: string | null
        }
        Insert: {
          body?: string | null
          created_at?: string | null
          group_id?: string | null
          id?: string
          image_url?: string | null
          is_anonymous?: boolean | null
          media_url?: string | null
          reply_to?: string | null
          sender_id?: string | null
          text?: string | null
          text_search?: unknown
          topic_id?: string | null
          type?: string | null
          user_id?: string | null
        }
        Update: {
          body?: string | null
          created_at?: string | null
          group_id?: string | null
          id?: string
          image_url?: string | null
          is_anonymous?: boolean | null
          media_url?: string | null
          reply_to?: string | null
          sender_id?: string | null
          text?: string | null
          text_search?: unknown
          topic_id?: string | null
          type?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "messages_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "community_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_topic_id_fkey"
            columns: ["topic_id"]
            isOneToOne: false
            referencedRelation: "group_topics"
            referencedColumns: ["id"]
          },
        ]
      }
      mfa_reset_tokens: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          token_hash: string
          used_at: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          expires_at: string
          id?: string
          token_hash: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          token_hash?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      moderation_log: {
        Row: {
          categories: string[]
          content_type: string
          created_at: string
          event_id: string
          id: string
          model: string | null
          target_id: string
          user_id: string
          verdict: string
        }
        Insert: {
          categories?: string[]
          content_type: string
          created_at?: string
          event_id: string
          id?: string
          model?: string | null
          target_id: string
          user_id: string
          verdict: string
        }
        Update: {
          categories?: string[]
          content_type?: string
          created_at?: string
          event_id?: string
          id?: string
          model?: string | null
          target_id?: string
          user_id?: string
          verdict?: string
        }
        Relationships: [
          {
            foreignKeyName: "moderation_log_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moderation_log_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          booking_id: string | null
          business_id: string | null
          content: string | null
          created_at: string
          dedupe_key: string
          email_params: Json | null
          email_sent_at: string | null
          email_status: string
          id: string
          is_read: boolean
          link_path: string | null
          scheduled_for: string | null
          status: string
          title: string | null
          type: string
          user_id: string
        }
        Insert: {
          booking_id?: string | null
          business_id?: string | null
          content?: string | null
          created_at?: string
          dedupe_key: string
          email_params?: Json | null
          email_sent_at?: string | null
          email_status?: string
          id?: string
          is_read?: boolean
          link_path?: string | null
          scheduled_for?: string | null
          status?: string
          title?: string | null
          type?: string
          user_id: string
        }
        Update: {
          booking_id?: string | null
          business_id?: string | null
          content?: string | null
          created_at?: string
          dedupe_key?: string
          email_params?: Json | null
          email_sent_at?: string | null
          email_status?: string
          id?: string
          is_read?: boolean
          link_path?: string | null
          scheduled_for?: string | null
          status?: string
          title?: string | null
          type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      path_content_tags: {
        Row: {
          author_id: string | null
          business_id: string | null
          city: string | null
          classified_at: string
          classifier_version: number
          country_id: string | null
          entity_created_at: string | null
          immigration_stage: string | null
          industry: string | null
          intent_types: string[]
          kind: string
          language: string | null
          match_strength: number
          origin_country_id: string | null
          target_id: string
          topics: string[]
          youtube_author: string | null
          youtube_fetch_attempts: number
          youtube_fetched_at: string | null
          youtube_title: string | null
        }
        Insert: {
          author_id?: string | null
          business_id?: string | null
          city?: string | null
          classified_at?: string
          classifier_version?: number
          country_id?: string | null
          entity_created_at?: string | null
          immigration_stage?: string | null
          industry?: string | null
          intent_types?: string[]
          kind?: string
          language?: string | null
          match_strength?: number
          origin_country_id?: string | null
          target_id: string
          topics?: string[]
          youtube_author?: string | null
          youtube_fetch_attempts?: number
          youtube_fetched_at?: string | null
          youtube_title?: string | null
        }
        Update: {
          author_id?: string | null
          business_id?: string | null
          city?: string | null
          classified_at?: string
          classifier_version?: number
          country_id?: string | null
          entity_created_at?: string | null
          immigration_stage?: string | null
          industry?: string | null
          intent_types?: string[]
          kind?: string
          language?: string | null
          match_strength?: number
          origin_country_id?: string | null
          target_id?: string
          topics?: string[]
          youtube_author?: string | null
          youtube_fetch_attempts?: number
          youtube_fetched_at?: string | null
          youtube_title?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "path_content_tags_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "path_content_tags_origin_country_id_fkey"
            columns: ["origin_country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
        ]
      }
      path_keywords: {
        Row: {
          city: string | null
          country_id: string | null
          created_at: string
          id: string
          immigration_stage: string | null
          industry: string | null
          intent_type: string | null
          is_active: boolean
          keyword: string
          locale: string
          topic: string | null
          weight: number
        }
        Insert: {
          city?: string | null
          country_id?: string | null
          created_at?: string
          id?: string
          immigration_stage?: string | null
          industry?: string | null
          intent_type?: string | null
          is_active?: boolean
          keyword: string
          locale?: string
          topic?: string | null
          weight?: number
        }
        Update: {
          city?: string | null
          country_id?: string | null
          created_at?: string
          id?: string
          immigration_stage?: string | null
          industry?: string | null
          intent_type?: string | null
          is_active?: boolean
          keyword?: string
          locale?: string
          topic?: string | null
          weight?: number
        }
        Relationships: [
          {
            foreignKeyName: "path_keywords_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
        ]
      }
      path_signal_events: {
        Row: {
          country_id: string | null
          created_at: string
          entity_id: string | null
          entity_kind: string | null
          event_type: string
          id: number
          intent_type: string | null
          path_id: string | null
          percent_watched: number | null
          post_id: string | null
          surface: string | null
          topic: string | null
          user_id: string
          variant: string | null
          watch_seconds: number | null
        }
        Insert: {
          country_id?: string | null
          created_at?: string
          entity_id?: string | null
          entity_kind?: string | null
          event_type: string
          id?: never
          intent_type?: string | null
          path_id?: string | null
          percent_watched?: number | null
          post_id?: string | null
          surface?: string | null
          topic?: string | null
          user_id: string
          variant?: string | null
          watch_seconds?: number | null
        }
        Update: {
          country_id?: string | null
          created_at?: string
          entity_id?: string | null
          entity_kind?: string | null
          event_type?: string
          id?: never
          intent_type?: string | null
          path_id?: string | null
          percent_watched?: number | null
          post_id?: string | null
          surface?: string | null
          topic?: string | null
          user_id?: string
          variant?: string | null
          watch_seconds?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "path_signal_events_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "path_signal_events_path_id_fkey"
            columns: ["path_id"]
            isOneToOne: false
            referencedRelation: "paths"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "path_signal_events_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "path_signal_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "path_signal_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      path_stages: {
        Row: {
          created_at: string
          id: string
          path_id: string
          position: number
          slug: string
          title_en: string
          title_pt: string
          topics: string[]
        }
        Insert: {
          created_at?: string
          id?: string
          path_id: string
          position?: number
          slug: string
          title_en: string
          title_pt: string
          topics?: string[]
        }
        Update: {
          created_at?: string
          id?: string
          path_id?: string
          position?: number
          slug?: string
          title_en?: string
          title_pt?: string
          topics?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "path_stages_path_id_fkey"
            columns: ["path_id"]
            isOneToOne: false
            referencedRelation: "paths"
            referencedColumns: ["id"]
          },
        ]
      }
      paths: {
        Row: {
          created_at: string
          description_en: string | null
          description_pt: string | null
          destination_city: string | null
          destination_country_id: string | null
          icon: string | null
          id: string
          industry: string | null
          metadata: Json
          origin_country_id: string | null
          slug: string
          status: string
          title_en: string
          title_pt: string
          topics: string[]
          type: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          description_en?: string | null
          description_pt?: string | null
          destination_city?: string | null
          destination_country_id?: string | null
          icon?: string | null
          id?: string
          industry?: string | null
          metadata?: Json
          origin_country_id?: string | null
          slug: string
          status?: string
          title_en: string
          title_pt: string
          topics?: string[]
          type: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description_en?: string | null
          description_pt?: string | null
          destination_city?: string | null
          destination_country_id?: string | null
          icon?: string | null
          id?: string
          industry?: string | null
          metadata?: Json
          origin_country_id?: string | null
          slug?: string
          status?: string
          title_en?: string
          title_pt?: string
          topics?: string[]
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "paths_destination_country_id_fkey"
            columns: ["destination_country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paths_origin_country_id_fkey"
            columns: ["origin_country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
        ]
      }
      paths_settings: {
        Row: {
          contextual_paths_enabled: boolean
          coverage_thresholds: Json
          id: boolean
          max_events_per_batch: number
          max_watch_seconds: number
          path_suggestions_enabled: boolean
          paths_enabled: boolean
          ranking: Json
          related_videos_enabled: boolean
          rollout_percent: number
          scoring: Json
          staff_always_enabled: boolean
          thresholds: Json
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          contextual_paths_enabled?: boolean
          coverage_thresholds?: Json
          id?: boolean
          max_events_per_batch?: number
          max_watch_seconds?: number
          path_suggestions_enabled?: boolean
          paths_enabled?: boolean
          ranking?: Json
          related_videos_enabled?: boolean
          rollout_percent?: number
          scoring?: Json
          staff_always_enabled?: boolean
          thresholds?: Json
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          contextual_paths_enabled?: boolean
          coverage_thresholds?: Json
          id?: boolean
          max_events_per_batch?: number
          max_watch_seconds?: number
          path_suggestions_enabled?: boolean
          paths_enabled?: boolean
          ranking?: Json
          related_videos_enabled?: boolean
          rollout_percent?: number
          scoring?: Json
          staff_always_enabled?: boolean
          thresholds?: Json
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "paths_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paths_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_assistance_sessions: {
        Row: {
          activated_at: string | null
          activated_by: string | null
          active: boolean
          deactivated_at: string | null
          deactivated_by: string | null
          reference: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          activated_at?: string | null
          activated_by?: string | null
          active?: boolean
          deactivated_at?: string | null
          deactivated_by?: string | null
          reference?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          activated_at?: string | null
          activated_by?: string | null
          active?: boolean
          deactivated_at?: string | null
          deactivated_by?: string | null
          reference?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_assistance_sessions_activated_by_fkey"
            columns: ["activated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_assistance_sessions_activated_by_fkey"
            columns: ["activated_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_assistance_sessions_deactivated_by_fkey"
            columns: ["deactivated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_assistance_sessions_deactivated_by_fkey"
            columns: ["deactivated_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_assistance_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_assistance_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_card_items: {
        Row: {
          enabled: boolean
          item_id: string
          purpose: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          enabled?: boolean
          item_id: string
          purpose: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          enabled?: boolean
          item_id?: string
          purpose?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_card_items_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_card_items_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_checkouts: {
        Row: {
          ad_account_id: string | null
          amount_minor: number
          check_attempts: number
          checkout_url: string | null
          completed_at: string | null
          created_at: string
          currency: string
          failure_code: string | null
          first_paid_at: string | null
          id: string
          last_checked_at: string | null
          last_provider_payment_status: string | null
          last_provider_status: string | null
          livemode: boolean
          opened_at: string | null
          provider_customer_id: string | null
          provider_open_at: string | null
          provider_payment_intent: string | null
          provider_session_id: string | null
          provider_subscription_id: string | null
          purpose: string
          reference_id: string
          returned_at: string | null
          reversed_minor: number
          review_note: string | null
          review_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          snapshot: Json
          status: string
          user_id: string | null
        }
        Insert: {
          ad_account_id?: string | null
          amount_minor: number
          check_attempts?: number
          checkout_url?: string | null
          completed_at?: string | null
          created_at?: string
          currency: string
          failure_code?: string | null
          first_paid_at?: string | null
          id?: string
          last_checked_at?: string | null
          last_provider_payment_status?: string | null
          last_provider_status?: string | null
          livemode: boolean
          opened_at?: string | null
          provider_customer_id?: string | null
          provider_open_at?: string | null
          provider_payment_intent?: string | null
          provider_session_id?: string | null
          provider_subscription_id?: string | null
          purpose: string
          reference_id: string
          returned_at?: string | null
          reversed_minor?: number
          review_note?: string | null
          review_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          snapshot?: Json
          status?: string
          user_id?: string | null
        }
        Update: {
          ad_account_id?: string | null
          amount_minor?: number
          check_attempts?: number
          checkout_url?: string | null
          completed_at?: string | null
          created_at?: string
          currency?: string
          failure_code?: string | null
          first_paid_at?: string | null
          id?: string
          last_checked_at?: string | null
          last_provider_payment_status?: string | null
          last_provider_status?: string | null
          livemode?: boolean
          opened_at?: string | null
          provider_customer_id?: string | null
          provider_open_at?: string | null
          provider_payment_intent?: string | null
          provider_session_id?: string | null
          provider_subscription_id?: string | null
          purpose?: string
          reference_id?: string
          returned_at?: string | null
          reversed_minor?: number
          review_note?: string | null
          review_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          snapshot?: Json
          status?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_checkouts_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_checkouts_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_checkouts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_checkouts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_claims: {
        Row: {
          amount_claimed: number
          bank_account_id: string | null
          category_id: string | null
          charge_transaction_id: string | null
          created_at: string
          currency: string
          id: string
          note: string | null
          payment_transaction_id: string | null
          reference: string | null
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          user_id: string
        }
        Insert: {
          amount_claimed: number
          bank_account_id?: string | null
          category_id?: string | null
          charge_transaction_id?: string | null
          created_at?: string
          currency: string
          id?: string
          note?: string | null
          payment_transaction_id?: string | null
          reference?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          user_id: string
        }
        Update: {
          amount_claimed?: number
          bank_account_id?: string | null
          category_id?: string | null
          charge_transaction_id?: string | null
          created_at?: string
          currency?: string
          id?: string
          note?: string | null
          payment_transaction_id?: string | null
          reference?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_claims_bank_account_id_fkey"
            columns: ["bank_account_id"]
            isOneToOne: false
            referencedRelation: "bank_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_claims_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "financial_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_claims_charge_transaction_id_fkey"
            columns: ["charge_transaction_id"]
            isOneToOne: false
            referencedRelation: "financial_charge_status"
            referencedColumns: ["charge_id"]
          },
          {
            foreignKeyName: "payment_claims_charge_transaction_id_fkey"
            columns: ["charge_transaction_id"]
            isOneToOne: false
            referencedRelation: "financial_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_claims_currency_fkey"
            columns: ["currency"]
            isOneToOne: false
            referencedRelation: "financial_currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "payment_claims_payment_transaction_id_fkey"
            columns: ["payment_transaction_id"]
            isOneToOne: false
            referencedRelation: "financial_charge_status"
            referencedColumns: ["charge_id"]
          },
          {
            foreignKeyName: "payment_claims_payment_transaction_id_fkey"
            columns: ["payment_transaction_id"]
            isOneToOne: false
            referencedRelation: "financial_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_claims_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_claims_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_claims_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_claims_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_events: {
        Row: {
          attempts: number
          body_sha256: string
          event_id: string
          lease_until: string | null
          livemode: boolean | null
          next_attempt_at: string
          outcome: Json | null
          processed_at: string | null
          provider_created_at: string | null
          received_at: string
          shape: Json | null
          status: string
          subject: Json
          type: string
        }
        Insert: {
          attempts?: number
          body_sha256: string
          event_id: string
          lease_until?: string | null
          livemode?: boolean | null
          next_attempt_at?: string
          outcome?: Json | null
          processed_at?: string | null
          provider_created_at?: string | null
          received_at?: string
          shape?: Json | null
          status?: string
          subject?: Json
          type: string
        }
        Update: {
          attempts?: number
          body_sha256?: string
          event_id?: string
          lease_until?: string | null
          livemode?: boolean | null
          next_attempt_at?: string
          outcome?: Json | null
          processed_at?: string | null
          provider_created_at?: string | null
          received_at?: string
          shape?: Json | null
          status?: string
          subject?: Json
          type?: string
        }
        Relationships: []
      }
      payment_provider_state: {
        Row: {
          checked_at: string | null
          code: string | null
          degraded_until: string | null
          failures_in_window: number
          failures_window_start: string | null
          id: boolean
          livemode: boolean | null
          missing_events: string[] | null
          previous_secret_since: string | null
          status: string
          updated_at: string
          webhook_active: boolean | null
          webhook_consecutive_failures: number | null
        }
        Insert: {
          checked_at?: string | null
          code?: string | null
          degraded_until?: string | null
          failures_in_window?: number
          failures_window_start?: string | null
          id?: boolean
          livemode?: boolean | null
          missing_events?: string[] | null
          previous_secret_since?: string | null
          status?: string
          updated_at?: string
          webhook_active?: boolean | null
          webhook_consecutive_failures?: number | null
        }
        Update: {
          checked_at?: string | null
          code?: string | null
          degraded_until?: string | null
          failures_in_window?: number
          failures_window_start?: string | null
          id?: boolean
          livemode?: boolean | null
          missing_events?: string[] | null
          previous_secret_since?: string | null
          status?: string
          updated_at?: string
          webhook_active?: boolean | null
          webhook_consecutive_failures?: number | null
        }
        Relationships: []
      }
      payment_refunds: {
        Row: {
          amount_minor: number
          checkout_id: string
          credits_action: string
          credits_taken_back: number
          finished_at: string | null
          id: string
          provider_ref: string | null
          reason: string | null
          requested_at: string
          requested_by: string | null
          resolve_note: string | null
          resolved_by: string | null
          status: string
        }
        Insert: {
          amount_minor: number
          checkout_id: string
          credits_action?: string
          credits_taken_back?: number
          finished_at?: string | null
          id?: string
          provider_ref?: string | null
          reason?: string | null
          requested_at?: string
          requested_by?: string | null
          resolve_note?: string | null
          resolved_by?: string | null
          status?: string
        }
        Update: {
          amount_minor?: number
          checkout_id?: string
          credits_action?: string
          credits_taken_back?: number
          finished_at?: string | null
          id?: string
          provider_ref?: string | null
          reason?: string | null
          requested_at?: string
          requested_by?: string | null
          resolve_note?: string | null
          resolved_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_refunds_checkout_id_fkey"
            columns: ["checkout_id"]
            isOneToOne: false
            referencedRelation: "payment_checkouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_refunds_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_refunds_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_refunds_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_refunds_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_settings: {
        Row: {
          card_currencies: string[]
          card_mode: string
          card_purposes: string[]
          id: boolean
          min_account_age_hours: number
          renewal_confirm_hours: number
          replace_manual_max_days: number
          reuse_minutes: number
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          card_currencies?: string[]
          card_mode?: string
          card_purposes?: string[]
          id?: boolean
          min_account_age_hours?: number
          renewal_confirm_hours?: number
          replace_manual_max_days?: number
          reuse_minutes?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          card_currencies?: string[]
          card_mode?: string
          card_purposes?: string[]
          id?: boolean
          min_account_age_hours?: number
          renewal_confirm_hours?: number
          replace_manual_max_days?: number
          reuse_minutes?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_subscription_periods: {
        Row: {
          amount_minor: number | null
          currency: string | null
          evidence: string
          period_end: string
          period_start: string
          provider_subscription_id: string
          recorded_at: string
        }
        Insert: {
          amount_minor?: number | null
          currency?: string | null
          evidence: string
          period_end: string
          period_start: string
          provider_subscription_id: string
          recorded_at?: string
        }
        Update: {
          amount_minor?: number | null
          currency?: string | null
          evidence?: string
          period_end?: string
          period_start?: string
          provider_subscription_id?: string
          recorded_at?: string
        }
        Relationships: []
      }
      payment_tasks: {
        Row: {
          at_period_end: boolean
          attempts: number
          created_at: string
          done_at: string | null
          id: string
          kind: string
          last_code: string | null
          livemode: boolean | null
          next_attempt_at: string
          provider_subscription_id: string
          reason: string | null
          status: string
        }
        Insert: {
          at_period_end?: boolean
          attempts?: number
          created_at?: string
          done_at?: string | null
          id?: string
          kind: string
          last_code?: string | null
          livemode?: boolean | null
          next_attempt_at?: string
          provider_subscription_id: string
          reason?: string | null
          status?: string
        }
        Update: {
          at_period_end?: boolean
          attempts?: number
          created_at?: string
          done_at?: string | null
          id?: string
          kind?: string
          last_code?: string | null
          livemode?: boolean | null
          next_attempt_at?: string
          provider_subscription_id?: string
          reason?: string | null
          status?: string
        }
        Relationships: []
      }
      platform_security_attempts: {
        Row: {
          created_at: string
          id: string
          key: string
          succeeded: boolean
          user_id: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          key: string
          succeeded: boolean
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          key?: string
          succeeded?: boolean
          user_id?: string | null
        }
        Relationships: []
      }
      platform_security_codes: {
        Row: {
          code_hash: string
          key: string
          updated_at: string
        }
        Insert: {
          code_hash: string
          key: string
          updated_at?: string
        }
        Update: {
          code_hash?: string
          key?: string
          updated_at?: string
        }
        Relationships: []
      }
      platform_settings: {
        Row: {
          bool_value: boolean
          key: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          bool_value?: boolean
          key: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          bool_value?: boolean
          key?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      poll_options: {
        Row: {
          id: string
          label: string
          poll_id: string
          position: number
          votes_count: number
        }
        Insert: {
          id?: string
          label: string
          poll_id: string
          position: number
          votes_count?: number
        }
        Update: {
          id?: string
          label?: string
          poll_id?: string
          position?: number
          votes_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "poll_options_poll_id_fkey"
            columns: ["poll_id"]
            isOneToOne: false
            referencedRelation: "polls"
            referencedColumns: ["id"]
          },
        ]
      }
      poll_votes: {
        Row: {
          created_at: string
          id: string
          option_id: string
          poll_id: string
          voter_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          option_id: string
          poll_id: string
          voter_id: string
        }
        Update: {
          created_at?: string
          id?: string
          option_id?: string
          poll_id?: string
          voter_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "poll_votes_option_id_fkey"
            columns: ["option_id"]
            isOneToOne: false
            referencedRelation: "poll_options"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "poll_votes_poll_id_fkey"
            columns: ["poll_id"]
            isOneToOne: false
            referencedRelation: "polls"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "poll_votes_voter_id_fkey"
            columns: ["voter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "poll_votes_voter_id_fkey"
            columns: ["voter_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      polls: {
        Row: {
          allow_multiple: boolean
          created_at: string
          creator_id: string
          delete_at: string
          expires_at: string
          id: string
          post_id: string | null
          question: string
          story_id: string | null
        }
        Insert: {
          allow_multiple?: boolean
          created_at?: string
          creator_id: string
          delete_at: string
          expires_at: string
          id?: string
          post_id?: string | null
          question: string
          story_id?: string | null
        }
        Update: {
          allow_multiple?: boolean
          created_at?: string
          creator_id?: string
          delete_at?: string
          expires_at?: string
          id?: string
          post_id?: string | null
          question?: string
          story_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "polls_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "polls_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "polls_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "polls_story_id_fkey"
            columns: ["story_id"]
            isOneToOne: false
            referencedRelation: "turismo_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      post_community_groups: {
        Row: {
          created_at: string | null
          group_id: string | null
          id: string
          post_id: string | null
        }
        Insert: {
          created_at?: string | null
          group_id?: string | null
          id?: string
          post_id?: string | null
        }
        Update: {
          created_at?: string | null
          group_id?: string | null
          id?: string
          post_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "post_community_groups_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "community_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "post_community_groups_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      post_moderation: {
        Row: {
          moderated_at: string
          moderated_by: string | null
          note: string | null
          post_id: string
        }
        Insert: {
          moderated_at?: string
          moderated_by?: string | null
          note?: string | null
          post_id: string
        }
        Update: {
          moderated_at?: string
          moderated_by?: string | null
          note?: string | null
          post_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_moderation_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: true
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      post_reactions: {
        Row: {
          created_at: string
          id: string
          post_id: string
          reaction: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          post_id: string
          reaction?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          post_id?: string
          reaction?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_reactions_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "post_reactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "post_reactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      post_slides: {
        Row: {
          background_color: string
          content: string | null
          created_at: string
          id: string
          position: number
          post_id: string
          text_align: string
          title: string | null
          vertical_align: string
        }
        Insert: {
          background_color?: string
          content?: string | null
          created_at?: string
          id?: string
          position: number
          post_id: string
          text_align?: string
          title?: string | null
          vertical_align?: string
        }
        Update: {
          background_color?: string
          content?: string | null
          created_at?: string
          id?: string
          position?: number
          post_id?: string
          text_align?: string
          title?: string | null
          vertical_align?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_slides_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      posts: {
        Row: {
          author_id: string | null
          background_id: string | null
          business_id: string | null
          comments_count: number
          content: string | null
          created_at: string | null
          hashtags: string[]
          id: string
          image_url: string | null
          is_turismo: boolean | null
          likes_count: number
          moderated_at: string | null
          moderated_by: string | null
          moderation_note: string | null
          referenced_article_id: string | null
          reposts_count: number
          route_destination_country_id: string | null
          route_origin_country_id: string | null
          route_phrase: string | null
          status: string
          text_align: string
          title: string | null
          vertical_align: string
          youtube_url: string | null
        }
        Insert: {
          author_id?: string | null
          background_id?: string | null
          business_id?: string | null
          comments_count?: number
          content?: string | null
          created_at?: string | null
          hashtags?: string[]
          id?: string
          image_url?: string | null
          is_turismo?: boolean | null
          likes_count?: number
          moderated_at?: string | null
          moderated_by?: string | null
          moderation_note?: string | null
          referenced_article_id?: string | null
          reposts_count?: number
          route_destination_country_id?: string | null
          route_origin_country_id?: string | null
          route_phrase?: string | null
          status?: string
          text_align?: string
          title?: string | null
          vertical_align?: string
          youtube_url?: string | null
        }
        Update: {
          author_id?: string | null
          background_id?: string | null
          business_id?: string | null
          comments_count?: number
          content?: string | null
          created_at?: string | null
          hashtags?: string[]
          id?: string
          image_url?: string | null
          is_turismo?: boolean | null
          likes_count?: number
          moderated_at?: string | null
          moderated_by?: string | null
          moderation_note?: string | null
          referenced_article_id?: string | null
          reposts_count?: number
          route_destination_country_id?: string | null
          route_origin_country_id?: string | null
          route_phrase?: string | null
          status?: string
          text_align?: string
          title?: string | null
          vertical_align?: string
          youtube_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "posts_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "posts_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "posts_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "posts_referenced_article_id_fkey"
            columns: ["referenced_article_id"]
            isOneToOne: false
            referencedRelation: "blog_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      professional_client_notes: {
        Row: {
          author_id: string
          body: string
          business_id: string
          client_id: string
          created_at: string
          id: string
        }
        Insert: {
          author_id: string
          body: string
          business_id: string
          client_id: string
          created_at?: string
          id?: string
        }
        Update: {
          author_id?: string
          body?: string
          business_id?: string
          client_id?: string
          created_at?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "professional_client_notes_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "professional_client_notes_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "professional_client_notes_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "professional_client_notes_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "professional_client_notes_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      professional_client_relationships: {
        Row: {
          business_id: string
          client_id: string
          created_at: string
          stage: string
          updated_at: string
        }
        Insert: {
          business_id: string
          client_id: string
          created_at?: string
          stage?: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          client_id?: string
          created_at?: string
          stage?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "professional_client_relationships_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "professional_client_relationships_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "professional_client_relationships_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          accompanying_count: number
          appointed_at: string | null
          appointed_by: string | null
          avatar_url: string | null
          bio: string | null
          birth_date: string | null
          community_visas: number
          companions_count: number
          continent: string | null
          country: string | null
          country_code: string | null
          created_at: string | null
          current_city: string | null
          current_city_id: number | null
          deactivated_until: string | null
          deactivation_reason: string | null
          email: string | null
          full_name: string | null
          gender: string | null
          id: string
          interests: string[]
          is_banned: boolean | null
          language: string | null
          leadership_city: string | null
          leadership_country_id: string | null
          origin_city: string | null
          origin_city_id: number | null
          origin_continent: string | null
          origin_country: string | null
          origin_country_code: string | null
          destination_country: string | null
          destination_country_code: string | null
          platform_role: string
          poster_background_id: string | null
          poster_url: string | null
          preferred_language: string | null
          profession: string | null
          role: string | null
          spoken_languages: string[]
          status: string
          theme: string
          username: string | null
        }
        Insert: {
          accompanying_count?: number
          appointed_at?: string | null
          appointed_by?: string | null
          avatar_url?: string | null
          bio?: string | null
          birth_date?: string | null
          community_visas?: number
          companions_count?: number
          continent?: string | null
          country?: string | null
          country_code?: string | null
          created_at?: string | null
          current_city?: string | null
          current_city_id?: number | null
          deactivated_until?: string | null
          deactivation_reason?: string | null
          email?: string | null
          full_name?: string | null
          gender?: string | null
          id?: string
          interests?: string[]
          is_banned?: boolean | null
          language?: string | null
          leadership_city?: string | null
          leadership_country_id?: string | null
          origin_city?: string | null
          origin_city_id?: number | null
          origin_continent?: string | null
          origin_country?: string | null
          origin_country_code?: string | null
          destination_country?: string | null
          destination_country_code?: string | null
          platform_role?: string
          poster_background_id?: string | null
          poster_url?: string | null
          preferred_language?: string | null
          profession?: string | null
          role?: string | null
          spoken_languages?: string[]
          status?: string
          theme?: string
          username?: string | null
        }
        Update: {
          accompanying_count?: number
          appointed_at?: string | null
          appointed_by?: string | null
          avatar_url?: string | null
          bio?: string | null
          birth_date?: string | null
          community_visas?: number
          companions_count?: number
          continent?: string | null
          country?: string | null
          country_code?: string | null
          created_at?: string | null
          current_city?: string | null
          current_city_id?: number | null
          deactivated_until?: string | null
          deactivation_reason?: string | null
          email?: string | null
          full_name?: string | null
          gender?: string | null
          id?: string
          interests?: string[]
          is_banned?: boolean | null
          language?: string | null
          leadership_city?: string | null
          leadership_country_id?: string | null
          origin_city?: string | null
          origin_city_id?: number | null
          origin_continent?: string | null
          origin_country?: string | null
          origin_country_code?: string | null
          destination_country?: string | null
          destination_country_code?: string | null
          platform_role?: string
          poster_background_id?: string | null
          poster_url?: string | null
          preferred_language?: string | null
          profession?: string | null
          role?: string | null
          spoken_languages?: string[]
          status?: string
          theme?: string
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_appointed_by_fkey"
            columns: ["appointed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_appointed_by_fkey"
            columns: ["appointed_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_leadership_country_id_fkey"
            columns: ["leadership_country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
        ]
      }
      publicity_screens: {
        Row: {
          contact: string | null
          created_at: string | null
          description: string | null
          id: string
          link: string | null
          media_url: string
          public_id: string | null
          target_screen: string | null
          type: string | null
          user_avatar: string | null
          user_id: string | null
          user_name: string | null
        }
        Insert: {
          contact?: string | null
          created_at?: string | null
          description?: string | null
          id?: string
          link?: string | null
          media_url: string
          public_id?: string | null
          target_screen?: string | null
          type?: string | null
          user_avatar?: string | null
          user_id?: string | null
          user_name?: string | null
        }
        Update: {
          contact?: string | null
          created_at?: string | null
          description?: string | null
          id?: string
          link?: string | null
          media_url?: string
          public_id?: string | null
          target_screen?: string | null
          type?: string | null
          user_avatar?: string | null
          user_id?: string | null
          user_name?: string | null
        }
        Relationships: []
      }
      recommendation_daily_metrics: {
        Row: {
          day: string
          event_type: string
          events: number
          surface: string
          users: number
          variant: string
        }
        Insert: {
          day: string
          event_type: string
          events?: number
          surface: string
          users?: number
          variant?: string
        }
        Update: {
          day?: string
          event_type?: string
          events?: number
          surface?: string
          users?: number
          variant?: string
        }
        Relationships: []
      }
      recommendation_exposures: {
        Row: {
          engagements: number
          entity_id: string
          entity_kind: string
          first_seen_at: string
          impressions: number
          last_seen_at: string
          user_id: string
        }
        Insert: {
          engagements?: number
          entity_id: string
          entity_kind: string
          first_seen_at?: string
          impressions?: number
          last_seen_at?: string
          user_id: string
        }
        Update: {
          engagements?: number
          entity_id?: string
          entity_kind?: string
          first_seen_at?: string
          impressions?: number
          last_seen_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "recommendation_exposures_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recommendation_exposures_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      recommendation_feed_sessions: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          post_ids: string[]
          user_id: string
        }
        Insert: {
          created_at?: string
          expires_at?: string
          id?: string
          post_ids: string[]
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          post_ids?: string[]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "recommendation_feed_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recommendation_feed_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      recommendation_metrics_state: {
        Row: {
          id: boolean
          last_event_id: number
          rolled_up_at: string
        }
        Insert: {
          id?: boolean
          last_event_id?: number
          rolled_up_at?: string
        }
        Update: {
          id?: boolean
          last_event_id?: number
          rolled_up_at?: string
        }
        Relationships: []
      }
      recommendation_rate_limits: {
        Row: {
          action: string
          actor_id: string
          hits: number
          window_start: string
        }
        Insert: {
          action: string
          actor_id: string
          hits?: number
          window_start: string
        }
        Update: {
          action?: string
          actor_id?: string
          hits?: number
          window_start?: string
        }
        Relationships: []
      }
      recommendation_settings: {
        Row: {
          event_weights: Json
          experiments: Json
          home_feed_sessions_rollout_percent: number
          id: boolean
          learning_enabled: boolean
          limits: Json
          mix: Json
          profile_interest_map: Json
          recommendations_enabled: boolean
          rollout_percent: number
          staff_always_enabled: boolean
          surfaces: Json
          updated_at: string
          updated_by: string | null
          weights: Json
        }
        Insert: {
          event_weights?: Json
          experiments?: Json
          home_feed_sessions_rollout_percent?: number
          id?: boolean
          learning_enabled?: boolean
          limits?: Json
          mix?: Json
          profile_interest_map?: Json
          recommendations_enabled?: boolean
          rollout_percent?: number
          staff_always_enabled?: boolean
          surfaces?: Json
          updated_at?: string
          updated_by?: string | null
          weights?: Json
        }
        Update: {
          event_weights?: Json
          experiments?: Json
          home_feed_sessions_rollout_percent?: number
          id?: boolean
          learning_enabled?: boolean
          limits?: Json
          mix?: Json
          profile_interest_map?: Json
          recommendations_enabled?: boolean
          rollout_percent?: number
          staff_always_enabled?: boolean
          surfaces?: Json
          updated_at?: string
          updated_by?: string | null
          weights?: Json
        }
        Relationships: [
          {
            foreignKeyName: "recommendation_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recommendation_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      reports: {
        Row: {
          created_at: string
          id: string
          message_id: string | null
          pin_id: string | null
          post_id: string | null
          reason: string | null
          reported_user_id: string | null
          reporter_id: string | null
          short_id: string | null
          status: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          message_id?: string | null
          pin_id?: string | null
          post_id?: string | null
          reason?: string | null
          reported_user_id?: string | null
          reporter_id?: string | null
          short_id?: string | null
          status?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          message_id?: string | null
          pin_id?: string | null
          post_id?: string | null
          reason?: string | null
          reported_user_id?: string | null
          reporter_id?: string | null
          short_id?: string | null
          status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reports_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_pin_id_fkey"
            columns: ["pin_id"]
            isOneToOne: false
            referencedRelation: "geo_pins"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_reported_user_id_fkey"
            columns: ["reported_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_reported_user_id_fkey"
            columns: ["reported_user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_short_id_fkey"
            columns: ["short_id"]
            isOneToOne: false
            referencedRelation: "shorts"
            referencedColumns: ["id"]
          },
        ]
      }
      reposts: {
        Row: {
          author_id: string
          created_at: string | null
          id: string
          post_id: string
        }
        Insert: {
          author_id: string
          created_at?: string | null
          id?: string
          post_id: string
        }
        Update: {
          author_id?: string
          created_at?: string | null
          id?: string
          post_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reposts_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reposts_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reposts_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      reviews: {
        Row: {
          booking_id: string
          business_id: string
          comment: string
          created_at: string
          edited_at: string | null
          id: string
          rating: number
          session_month: string
          user_id: string
        }
        Insert: {
          booking_id: string
          business_id: string
          comment: string
          created_at?: string
          edited_at?: string | null
          id?: string
          rating: number
          session_month: string
          user_id: string
        }
        Update: {
          booking_id?: string
          business_id?: string
          comment?: string
          created_at?: string
          edited_at?: string | null
          id?: string
          rating?: number
          session_month?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reviews_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      saved_collection_items: {
        Row: {
          added_at: string
          collection_id: string
          saved_item_id: string
          user_id: string
        }
        Insert: {
          added_at?: string
          collection_id: string
          saved_item_id: string
          user_id?: string
        }
        Update: {
          added_at?: string
          collection_id?: string
          saved_item_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "saved_collection_items_collection_id_fkey"
            columns: ["collection_id"]
            isOneToOne: false
            referencedRelation: "saved_collections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "saved_collection_items_saved_item_id_fkey"
            columns: ["saved_item_id"]
            isOneToOne: false
            referencedRelation: "saved_items"
            referencedColumns: ["id"]
          },
        ]
      }
      saved_collections: {
        Row: {
          cover_saved_item_id: string | null
          created_at: string
          id: string
          kind: string
          name: string
          updated_at: string
          user_id: string
        }
        Insert: {
          cover_saved_item_id?: string | null
          created_at?: string
          id?: string
          kind?: string
          name: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          cover_saved_item_id?: string | null
          created_at?: string
          id?: string
          kind?: string
          name?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "saved_collections_cover_saved_item_id_fkey"
            columns: ["cover_saved_item_id"]
            isOneToOne: false
            referencedRelation: "saved_items"
            referencedColumns: ["id"]
          },
        ]
      }
      saved_items: {
        Row: {
          accommodation_id: string | null
          created_at: string
          direct_message_id: string | null
          id: string
          item_type: string
          job_id: string | null
          journey_id: string | null
          market_item_id: string | null
          message_id: string | null
          post_id: string | null
          short_id: string | null
          user_id: string
        }
        Insert: {
          accommodation_id?: string | null
          created_at?: string
          direct_message_id?: string | null
          id?: string
          item_type: string
          job_id?: string | null
          journey_id?: string | null
          market_item_id?: string | null
          message_id?: string | null
          post_id?: string | null
          short_id?: string | null
          user_id: string
        }
        Update: {
          accommodation_id?: string | null
          created_at?: string
          direct_message_id?: string | null
          id?: string
          item_type?: string
          job_id?: string | null
          journey_id?: string | null
          market_item_id?: string | null
          message_id?: string | null
          post_id?: string | null
          short_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "saved_items_accommodation_id_fkey"
            columns: ["accommodation_id"]
            isOneToOne: false
            referencedRelation: "accommodations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "saved_items_direct_message_id_fkey"
            columns: ["direct_message_id"]
            isOneToOne: false
            referencedRelation: "direct_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "saved_items_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "saved_items_journey_id_fkey"
            columns: ["journey_id"]
            isOneToOne: false
            referencedRelation: "turismo_journeys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "saved_items_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "saved_items_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "saved_items_short_id_fkey"
            columns: ["short_id"]
            isOneToOne: false
            referencedRelation: "shorts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "saved_items_market_item_id_fkey"
            columns: ["market_item_id"]
            isOneToOne: false
            referencedRelation: "market_items"
            referencedColumns: ["id"]
          },
        ]
      }
      scholarships: {
        Row: {
          country: string
          created_at: string
          deadline: string
          education_level: string
          funding_type: string
          id: string
          link: string
          provider: string
          requirements: string
          title: string
        }
        Insert: {
          country: string
          created_at?: string
          deadline: string
          education_level: string
          funding_type: string
          id?: string
          link: string
          provider: string
          requirements: string
          title: string
        }
        Update: {
          country?: string
          created_at?: string
          deadline?: string
          education_level?: string
          funding_type?: string
          id?: string
          link?: string
          provider?: string
          requirements?: string
          title?: string
        }
        Relationships: []
      }
      search_documents: {
        Row: {
          category: string | null
          city: string | null
          country: string | null
          deleted_at: string | null
          doc_version: number
          entity_id: string
          entity_type: string
          indexed_at: string | null
          indexed_version: number | null
          language: string | null
          lexeme: unknown
          link_path: string
          owner_id: string | null
          search_text: string
          source_created_at: string | null
          source_updated_at: string
          summary: string | null
          thumbnail: string | null
          title: string
          title_norm: string
          visibility: string
        }
        Insert: {
          category?: string | null
          city?: string | null
          country?: string | null
          deleted_at?: string | null
          doc_version?: number
          entity_id: string
          entity_type: string
          indexed_at?: string | null
          indexed_version?: number | null
          language?: string | null
          lexeme?: unknown
          link_path: string
          owner_id?: string | null
          search_text: string
          source_created_at?: string | null
          source_updated_at?: string
          summary?: string | null
          thumbnail?: string | null
          title: string
          title_norm: string
          visibility?: string
        }
        Update: {
          category?: string | null
          city?: string | null
          country?: string | null
          deleted_at?: string | null
          doc_version?: number
          entity_id?: string
          entity_type?: string
          indexed_at?: string | null
          indexed_version?: number | null
          language?: string | null
          lexeme?: unknown
          link_path?: string
          owner_id?: string | null
          search_text?: string
          source_created_at?: string | null
          source_updated_at?: string
          summary?: string | null
          thumbnail?: string | null
          title?: string
          title_norm?: string
          visibility?: string
        }
        Relationships: []
      }
      services: {
        Row: {
          admin_message: string | null
          amount: number | null
          archived_at: string | null
          available_days: string[] | null
          available_hours: string[] | null
          business_id: string | null
          confirmation: string
          created_at: string | null
          currency: string | null
          description: string
          duration: string | null
          id: string
          moderated_at: string | null
          moderated_by: string | null
          name: string | null
          paused: boolean
          price: number
          session_minutes: number
          status: string
          title: string | null
          turnaround_unit: string | null
          turnaround_value: number | null
          updated_at: string
          video_mode: string
        }
        Insert: {
          admin_message?: string | null
          amount?: number | null
          archived_at?: string | null
          available_days?: string[] | null
          available_hours?: string[] | null
          business_id?: string | null
          confirmation?: string
          created_at?: string | null
          currency?: string | null
          description?: string
          duration?: string | null
          id?: string
          moderated_at?: string | null
          moderated_by?: string | null
          name?: string | null
          paused?: boolean
          price?: number
          session_minutes?: number
          status?: string
          title?: string | null
          turnaround_unit?: string | null
          turnaround_value?: number | null
          updated_at?: string
          video_mode?: string
        }
        Update: {
          admin_message?: string | null
          amount?: number | null
          archived_at?: string | null
          available_days?: string[] | null
          available_hours?: string[] | null
          business_id?: string | null
          confirmation?: string
          created_at?: string | null
          currency?: string | null
          description?: string
          duration?: string | null
          id?: string
          moderated_at?: string | null
          moderated_by?: string | null
          name?: string | null
          paused?: boolean
          price?: number
          session_minutes?: number
          status?: string
          title?: string | null
          turnaround_unit?: string | null
          turnaround_value?: number | null
          updated_at?: string
          video_mode?: string
        }
        Relationships: [
          {
            foreignKeyName: "services_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      short_audit_log: {
        Row: {
          action: string
          actor_id: string | null
          business_page_id: string | null
          correlation_id: string | null
          created_at: string
          id: number
          metadata: Json
          new_state: string | null
          previous_state: string | null
          short_id: string | null
        }
        Insert: {
          action: string
          actor_id?: string | null
          business_page_id?: string | null
          correlation_id?: string | null
          created_at?: string
          id?: never
          metadata?: Json
          new_state?: string | null
          previous_state?: string | null
          short_id?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          business_page_id?: string | null
          correlation_id?: string | null
          created_at?: string
          id?: never
          metadata?: Json
          new_state?: string | null
          previous_state?: string | null
          short_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "short_audit_log_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "short_audit_log_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "short_audit_log_business_page_id_fkey"
            columns: ["business_page_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "short_audit_log_short_id_fkey"
            columns: ["short_id"]
            isOneToOne: false
            referencedRelation: "shorts"
            referencedColumns: ["id"]
          },
        ]
      }
      short_daily_metrics: {
        Row: {
          business_page_id: string
          comments: number
          completions: number
          day: string
          follows: number
          impressions: number
          likes: number
          negatives: number
          profile_visits: number
          saves: number
          shares: number
          short_id: string
          unique_viewers: number
          views: number
          watch_ms: number
        }
        Insert: {
          business_page_id: string
          comments?: number
          completions?: number
          day: string
          follows?: number
          impressions?: number
          likes?: number
          negatives?: number
          profile_visits?: number
          saves?: number
          shares?: number
          short_id: string
          unique_viewers?: number
          views?: number
          watch_ms?: number
        }
        Update: {
          business_page_id?: string
          comments?: number
          completions?: number
          day?: string
          follows?: number
          impressions?: number
          likes?: number
          negatives?: number
          profile_visits?: number
          saves?: number
          shares?: number
          short_id?: string
          unique_viewers?: number
          views?: number
          watch_ms?: number
        }
        Relationships: [
          {
            foreignKeyName: "short_daily_metrics_business_page_id_fkey"
            columns: ["business_page_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "short_daily_metrics_short_id_fkey"
            columns: ["short_id"]
            isOneToOne: false
            referencedRelation: "shorts"
            referencedColumns: ["id"]
          },
        ]
      }
      short_likes: {
        Row: {
          created_at: string
          id: string
          short_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          short_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          short_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "short_likes_short_id_fkey"
            columns: ["short_id"]
            isOneToOne: false
            referencedRelation: "shorts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "short_likes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "short_likes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      short_reposts: {
        Row: {
          created_at: string
          id: string
          short_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          short_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          short_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "short_reposts_short_id_fkey"
            columns: ["short_id"]
            isOneToOne: false
            referencedRelation: "shorts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "short_reposts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "short_reposts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      short_page_settings: {
        Row: {
          business_page_id: string
          daily_upload_limit: number | null
          monthly_upload_limit: number | null
          publishing_suspended: boolean
          suspension_reason: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          business_page_id: string
          daily_upload_limit?: number | null
          monthly_upload_limit?: number | null
          publishing_suspended?: boolean
          suspension_reason?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          business_page_id?: string
          daily_upload_limit?: number | null
          monthly_upload_limit?: number | null
          publishing_suspended?: boolean
          suspension_reason?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "short_page_settings_business_page_id_fkey"
            columns: ["business_page_id"]
            isOneToOne: true
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "short_page_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "short_page_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      short_page_usage: {
        Row: {
          business_page_id: string
          period_month: string
          processed_bytes: number
          processing_failures: number
          source_bytes: number
          updated_at: string
          uploads_completed: number
          uploads_started: number
        }
        Insert: {
          business_page_id: string
          period_month: string
          processed_bytes?: number
          processing_failures?: number
          source_bytes?: number
          updated_at?: string
          uploads_completed?: number
          uploads_started?: number
        }
        Update: {
          business_page_id?: string
          period_month?: string
          processed_bytes?: number
          processing_failures?: number
          source_bytes?: number
          updated_at?: string
          uploads_completed?: number
          uploads_started?: number
        }
        Relationships: [
          {
            foreignKeyName: "short_page_usage_business_page_id_fkey"
            columns: ["business_page_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      short_uploads: {
        Row: {
          attempt_count: number
          business_page_id: string
          completed_at: string | null
          created_at: string
          declared_size_bytes: number | null
          failure_reason: string | null
          id: string
          idempotency_key: string | null
          part_size_bytes: number | null
          parts: Json
          parts_completed: number
          parts_total: number | null
          r2_multipart_id: string | null
          r2_temp_key: string
          short_id: string
          source_size_bytes: number | null
          status: string
          updated_at: string
          upload_expires_at: string
          user_id: string
        }
        Insert: {
          attempt_count?: number
          business_page_id: string
          completed_at?: string | null
          created_at?: string
          declared_size_bytes?: number | null
          failure_reason?: string | null
          id?: string
          idempotency_key?: string | null
          part_size_bytes?: number | null
          parts?: Json
          parts_completed?: number
          parts_total?: number | null
          r2_multipart_id?: string | null
          r2_temp_key: string
          short_id: string
          source_size_bytes?: number | null
          status?: string
          updated_at?: string
          upload_expires_at: string
          user_id: string
        }
        Update: {
          attempt_count?: number
          business_page_id?: string
          completed_at?: string | null
          created_at?: string
          declared_size_bytes?: number | null
          failure_reason?: string | null
          id?: string
          idempotency_key?: string | null
          part_size_bytes?: number | null
          parts?: Json
          parts_completed?: number
          parts_total?: number | null
          r2_multipart_id?: string | null
          r2_temp_key?: string
          short_id?: string
          source_size_bytes?: number | null
          status?: string
          updated_at?: string
          upload_expires_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "short_uploads_business_page_id_fkey"
            columns: ["business_page_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "short_uploads_short_id_fkey"
            columns: ["short_id"]
            isOneToOne: false
            referencedRelation: "shorts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "short_uploads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "short_uploads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      short_user_signals: {
        Row: {
          commented: boolean
          completed: boolean
          counted_view_at: string | null
          first_seen_at: string
          followed_after_view: boolean
          impressions: number
          last_seen_at: string
          liked: boolean
          max_percent: number
          max_watch_ms: number
          not_interested: boolean
          replays: number
          reported: boolean
          saved: boolean
          shared: boolean
          short_id: string
          updated_at: string
          user_id: string
          visited_page: boolean
        }
        Insert: {
          commented?: boolean
          completed?: boolean
          counted_view_at?: string | null
          first_seen_at?: string
          followed_after_view?: boolean
          impressions?: number
          last_seen_at?: string
          liked?: boolean
          max_percent?: number
          max_watch_ms?: number
          not_interested?: boolean
          replays?: number
          reported?: boolean
          saved?: boolean
          shared?: boolean
          short_id: string
          updated_at?: string
          user_id: string
          visited_page?: boolean
        }
        Update: {
          commented?: boolean
          completed?: boolean
          counted_view_at?: string | null
          first_seen_at?: string
          followed_after_view?: boolean
          impressions?: number
          last_seen_at?: string
          liked?: boolean
          max_percent?: number
          max_watch_ms?: number
          not_interested?: boolean
          replays?: number
          reported?: boolean
          saved?: boolean
          shared?: boolean
          short_id?: string
          updated_at?: string
          user_id?: string
          visited_page?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "short_user_signals_short_id_fkey"
            columns: ["short_id"]
            isOneToOne: false
            referencedRelation: "shorts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "short_user_signals_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "short_user_signals_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      short_view_events: {
        Row: {
          business_page_id: string | null
          created_at: string
          event_type: string
          id: number
          percent_watched: number | null
          short_id: string
          surface: string | null
          user_id: string | null
          watch_ms: number | null
        }
        Insert: {
          business_page_id?: string | null
          created_at?: string
          event_type: string
          id?: never
          percent_watched?: number | null
          short_id: string
          surface?: string | null
          user_id?: string | null
          watch_ms?: number | null
        }
        Update: {
          business_page_id?: string | null
          created_at?: string
          event_type?: string
          id?: never
          percent_watched?: number | null
          short_id?: string
          surface?: string | null
          user_id?: string | null
          watch_ms?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "short_view_events_business_page_id_fkey"
            columns: ["business_page_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "short_view_events_short_id_fkey"
            columns: ["short_id"]
            isOneToOne: false
            referencedRelation: "shorts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "short_view_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "short_view_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      shorts: {
        Row: {
          aspect_ratio: number | null
          audio_codec: string | null
          author_user_id: string
          business_page_id: string
          caption: string | null
          category: string | null
          comments_count: number
          completions_count: number
          country_id: string | null
          created_at: string
          deleted_at: string | null
          duration_seconds: number | null
          exploration_stage: number
          failure_reason: string | null
          follows_from_short_count: number
          frame_rate: number | null
          height: number | null
          id: string
          impressions_count: number
          is_sponsored: boolean
          language: string | null
          likes_count: number
          master_manifest_path: string | null
          moderated_at: string | null
          moderated_by: string | null
          moderation_reason: string | null
          moderation_status: string
          negative_signals_count: number
          playback_type: string
          poster_path: string | null
          processed_size_bytes: number | null
          published_at: string | null
          quality_score: number
          ranking_score: number
          reposts_count: number
          saves_count: number
          scored_at: string | null
          shares_count: number
          source_size_bytes: number | null
          status: string
          thumbnail_path: string | null
          total_watch_ms: number
          unique_viewers_count: number
          updated_at: string
          video_codec: string | null
          video_path: string | null
          views_count: number
          visibility: string
          width: number | null
        }
        Insert: {
          aspect_ratio?: number | null
          audio_codec?: string | null
          author_user_id: string
          business_page_id: string
          caption?: string | null
          category?: string | null
          comments_count?: number
          completions_count?: number
          country_id?: string | null
          created_at?: string
          deleted_at?: string | null
          duration_seconds?: number | null
          exploration_stage?: number
          failure_reason?: string | null
          follows_from_short_count?: number
          frame_rate?: number | null
          height?: number | null
          id?: string
          impressions_count?: number
          is_sponsored?: boolean
          language?: string | null
          likes_count?: number
          master_manifest_path?: string | null
          moderated_at?: string | null
          moderated_by?: string | null
          moderation_reason?: string | null
          moderation_status?: string
          negative_signals_count?: number
          playback_type?: string
          poster_path?: string | null
          processed_size_bytes?: number | null
          published_at?: string | null
          quality_score?: number
          ranking_score?: number
          reposts_count?: number
          saves_count?: number
          scored_at?: string | null
          shares_count?: number
          source_size_bytes?: number | null
          status?: string
          thumbnail_path?: string | null
          total_watch_ms?: number
          unique_viewers_count?: number
          updated_at?: string
          video_codec?: string | null
          video_path?: string | null
          views_count?: number
          visibility?: string
          width?: number | null
        }
        Update: {
          aspect_ratio?: number | null
          audio_codec?: string | null
          author_user_id?: string
          business_page_id?: string
          caption?: string | null
          category?: string | null
          comments_count?: number
          completions_count?: number
          country_id?: string | null
          created_at?: string
          deleted_at?: string | null
          duration_seconds?: number | null
          exploration_stage?: number
          failure_reason?: string | null
          follows_from_short_count?: number
          frame_rate?: number | null
          height?: number | null
          id?: string
          impressions_count?: number
          is_sponsored?: boolean
          language?: string | null
          likes_count?: number
          master_manifest_path?: string | null
          moderated_at?: string | null
          moderated_by?: string | null
          moderation_reason?: string | null
          moderation_status?: string
          negative_signals_count?: number
          playback_type?: string
          poster_path?: string | null
          processed_size_bytes?: number | null
          published_at?: string | null
          quality_score?: number
          ranking_score?: number
          reposts_count?: number
          saves_count?: number
          scored_at?: string | null
          shares_count?: number
          source_size_bytes?: number | null
          status?: string
          thumbnail_path?: string | null
          total_watch_ms?: number
          unique_viewers_count?: number
          updated_at?: string
          video_codec?: string | null
          video_path?: string | null
          views_count?: number
          visibility?: string
          width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "shorts_author_user_id_fkey"
            columns: ["author_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shorts_author_user_id_fkey"
            columns: ["author_user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shorts_business_page_id_fkey"
            columns: ["business_page_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shorts_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shorts_moderated_by_fkey"
            columns: ["moderated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shorts_moderated_by_fkey"
            columns: ["moderated_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      shorts_rate_limits: {
        Row: {
          bucket: string
          hits: number
          user_id: string
          window_start: string
        }
        Insert: {
          bucket: string
          hits?: number
          user_id: string
          window_start: string
        }
        Update: {
          bucket?: string
          hits?: number
          user_id?: string
          window_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "shorts_rate_limits_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shorts_rate_limits_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      shorts_settings: {
        Row: {
          auto_publish_after_moderation: boolean
          caption_max_chars: number
          concurrent_upload_limit: number
          daily_upload_limit: number
          id: boolean
          max_duration_seconds: number
          max_frame_rate: number
          max_height: number
          max_source_bytes: number
          max_width: number
          monthly_source_bytes_limit: number
          monthly_upload_limit: number
          processing_enabled: boolean
          publishing_enabled: boolean
          ranking: Json
          shorts_enabled: boolean
          sponsored_enabled: boolean
          total_storage_bytes_limit: number
          updated_at: string
          updated_by: string | null
          upload_ttl_seconds: number
        }
        Insert: {
          auto_publish_after_moderation?: boolean
          caption_max_chars?: number
          concurrent_upload_limit?: number
          daily_upload_limit?: number
          id?: boolean
          max_duration_seconds?: number
          max_frame_rate?: number
          max_height?: number
          max_source_bytes?: number
          max_width?: number
          monthly_source_bytes_limit?: number
          monthly_upload_limit?: number
          processing_enabled?: boolean
          publishing_enabled?: boolean
          ranking?: Json
          shorts_enabled?: boolean
          sponsored_enabled?: boolean
          total_storage_bytes_limit?: number
          updated_at?: string
          updated_by?: string | null
          upload_ttl_seconds?: number
        }
        Update: {
          auto_publish_after_moderation?: boolean
          caption_max_chars?: number
          concurrent_upload_limit?: number
          daily_upload_limit?: number
          id?: boolean
          max_duration_seconds?: number
          max_frame_rate?: number
          max_height?: number
          max_source_bytes?: number
          max_width?: number
          monthly_source_bytes_limit?: number
          monthly_upload_limit?: number
          processing_enabled?: boolean
          publishing_enabled?: boolean
          ranking?: Json
          shorts_enabled?: boolean
          sponsored_enabled?: boolean
          total_storage_bytes_limit?: number
          updated_at?: string
          updated_by?: string | null
          upload_ttl_seconds?: number
        }
        Relationships: [
          {
            foreignKeyName: "shorts_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shorts_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      stamps: {
        Row: {
          author_id: string
          created_at: string | null
          id: string
          post_id: string
        }
        Insert: {
          author_id: string
          created_at?: string | null
          id?: string
          post_id: string
        }
        Update: {
          author_id?: string
          created_at?: string | null
          id?: string
          post_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stamps_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stamps_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stamps_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      stories: {
        Row: {
          content: string | null
          created_at: string | null
          expires_at: string | null
          id: string
          user_id: string | null
        }
        Insert: {
          content?: string | null
          created_at?: string | null
          expires_at?: string | null
          id?: string
          user_id?: string | null
        }
        Update: {
          content?: string | null
          created_at?: string | null
          expires_at?: string | null
          id?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "stories_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stories_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      turismo_journey_comment_likes: {
        Row: {
          author_id: string
          comment_id: string
          created_at: string
          id: string
        }
        Insert: {
          author_id: string
          comment_id: string
          created_at?: string
          id?: string
        }
        Update: {
          author_id?: string
          comment_id?: string
          created_at?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "turismo_journey_comment_likes_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turismo_journey_comment_likes_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turismo_journey_comment_likes_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "turismo_journey_comments"
            referencedColumns: ["id"]
          },
        ]
      }
      turismo_journey_comments: {
        Row: {
          author_id: string
          content: string
          created_at: string
          id: string
          journey_id: string
          likes_count: number
          parent_id: string | null
        }
        Insert: {
          author_id: string
          content: string
          created_at?: string
          id?: string
          journey_id: string
          likes_count?: number
          parent_id?: string | null
        }
        Update: {
          author_id?: string
          content?: string
          created_at?: string
          id?: string
          journey_id?: string
          likes_count?: number
          parent_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "turismo_journey_comments_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turismo_journey_comments_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turismo_journey_comments_journey_id_fkey"
            columns: ["journey_id"]
            isOneToOne: false
            referencedRelation: "turismo_journeys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turismo_journey_comments_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "turismo_journey_comments"
            referencedColumns: ["id"]
          },
        ]
      }
      turismo_journey_reposts: {
        Row: {
          author_id: string
          created_at: string
          id: string
          journey_id: string
        }
        Insert: {
          author_id: string
          created_at?: string
          id?: string
          journey_id: string
        }
        Update: {
          author_id?: string
          created_at?: string
          id?: string
          journey_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "turismo_journey_reposts_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turismo_journey_reposts_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turismo_journey_reposts_journey_id_fkey"
            columns: ["journey_id"]
            isOneToOne: false
            referencedRelation: "turismo_journeys"
            referencedColumns: ["id"]
          },
        ]
      }
      turismo_journey_stamps: {
        Row: {
          author_id: string
          created_at: string
          id: string
          journey_id: string
        }
        Insert: {
          author_id: string
          created_at?: string
          id?: string
          journey_id: string
        }
        Update: {
          author_id?: string
          created_at?: string
          id?: string
          journey_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "turismo_journey_stamps_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turismo_journey_stamps_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turismo_journey_stamps_journey_id_fkey"
            columns: ["journey_id"]
            isOneToOne: false
            referencedRelation: "turismo_journeys"
            referencedColumns: ["id"]
          },
        ]
      }
      turismo_journey_steps: {
        Row: {
          connections: string[] | null
          created_at: string | null
          description: string | null
          difficulty: number | null
          id: string
          journey_id: string
          location: string | null
          media_url: string | null
          position_x: number | null
          position_y: number | null
          step_date: string | null
          title: string
          updated_at: string | null
        }
        Insert: {
          connections?: string[] | null
          created_at?: string | null
          description?: string | null
          difficulty?: number | null
          id?: string
          journey_id: string
          location?: string | null
          media_url?: string | null
          position_x?: number | null
          position_y?: number | null
          step_date?: string | null
          title: string
          updated_at?: string | null
        }
        Update: {
          connections?: string[] | null
          created_at?: string | null
          description?: string | null
          difficulty?: number | null
          id?: string
          journey_id?: string
          location?: string | null
          media_url?: string | null
          position_x?: number | null
          position_y?: number | null
          step_date?: string | null
          title?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "turismo_journey_steps_journey_id_fkey"
            columns: ["journey_id"]
            isOneToOne: false
            referencedRelation: "turismo_journeys"
            referencedColumns: ["id"]
          },
        ]
      }
      turismo_journey_sub_steps: {
        Row: {
          completed: boolean
          created_at: string | null
          description: string | null
          id: string
          location: string | null
          step_date: string | null
          step_id: string
          title: string
          updated_at: string | null
        }
        Insert: {
          completed?: boolean
          created_at?: string | null
          description?: string | null
          id?: string
          location?: string | null
          step_date?: string | null
          step_id: string
          title: string
          updated_at?: string | null
        }
        Update: {
          completed?: boolean
          created_at?: string | null
          description?: string | null
          id?: string
          location?: string | null
          step_date?: string | null
          step_id?: string
          title?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "turismo_journey_sub_steps_step_id_fkey"
            columns: ["step_id"]
            isOneToOne: false
            referencedRelation: "turismo_journey_steps"
            referencedColumns: ["id"]
          },
        ]
      }
      turismo_journeys: {
        Row: {
          comments_count: number
          created_at: string | null
          description: string | null
          id: string
          likes_count: number
          media_url: string | null
          objective: string | null
          reposts_count: number
          status: string | null
          title: string
          updated_at: string | null
          user_id: string
        }
        Insert: {
          comments_count?: number
          created_at?: string | null
          description?: string | null
          id?: string
          likes_count?: number
          media_url?: string | null
          objective?: string | null
          reposts_count?: number
          status?: string | null
          title: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          comments_count?: number
          created_at?: string | null
          description?: string | null
          id?: string
          likes_count?: number
          media_url?: string | null
          objective?: string | null
          reposts_count?: number
          status?: string | null
          title?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "turismo_journeys_user_id_profiles_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turismo_journeys_user_id_profiles_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      turismo_post_views: {
        Row: {
          id: string
          post_id: string
          viewed_at: string
          viewer_id: string
        }
        Insert: {
          id?: string
          post_id: string
          viewed_at?: string
          viewer_id: string
        }
        Update: {
          id?: string
          post_id?: string
          viewed_at?: string
          viewer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "turismo_post_views_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "turismo_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turismo_post_views_viewer_id_fkey"
            columns: ["viewer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turismo_post_views_viewer_id_fkey"
            columns: ["viewer_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      turismo_posts: {
        Row: {
          background_id: string | null
          comments_count: number
          created_at: string | null
          description: string | null
          duration_seconds: number | null
          expires_at: string | null
          geom: unknown
          height: number | null
          help_request_id: string | null
          id: string
          latitude: number | null
          longitude: number | null
          media_type: string
          media_url: string
          poster_path: string | null
          reactions_count: number | null
          source_size_bytes: number | null
          status: string
          user_id: string
          video_path: string | null
          views_count: number | null
          width: number | null
        }
        Insert: {
          background_id?: string | null
          comments_count?: number
          created_at?: string | null
          description?: string | null
          duration_seconds?: number | null
          expires_at?: string | null
          geom?: unknown
          height?: number | null
          help_request_id?: string | null
          id?: string
          latitude?: number | null
          longitude?: number | null
          media_type?: string
          media_url: string
          poster_path?: string | null
          reactions_count?: number | null
          source_size_bytes?: number | null
          status?: string
          user_id: string
          video_path?: string | null
          views_count?: number | null
          width?: number | null
        }
        Update: {
          background_id?: string | null
          comments_count?: number
          created_at?: string | null
          description?: string | null
          duration_seconds?: number | null
          expires_at?: string | null
          geom?: unknown
          height?: number | null
          help_request_id?: string | null
          id?: string
          latitude?: number | null
          longitude?: number | null
          media_type?: string
          media_url?: string
          poster_path?: string | null
          reactions_count?: number | null
          source_size_bytes?: number | null
          status?: string
          user_id?: string
          video_path?: string | null
          views_count?: number | null
          width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "turismo_posts_help_request_id_fkey"
            columns: ["help_request_id"]
            isOneToOne: false
            referencedRelation: "community_help_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turismo_posts_user_id_profiles_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turismo_posts_user_id_profiles_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      turismo_story_uploads: {
        Row: {
          completed_at: string | null
          created_at: string
          declared_size_bytes: number | null
          failure_reason: string | null
          id: string
          idempotency_key: string | null
          part_size_bytes: number | null
          parts: Json
          parts_completed: number
          parts_total: number | null
          r2_multipart_id: string | null
          r2_temp_key: string
          source_size_bytes: number | null
          status: string
          story_id: string
          updated_at: string
          upload_expires_at: string
          user_id: string
        }
        Insert: {
          completed_at?: string | null
          created_at?: string
          declared_size_bytes?: number | null
          failure_reason?: string | null
          id?: string
          idempotency_key?: string | null
          part_size_bytes?: number | null
          parts?: Json
          parts_completed?: number
          parts_total?: number | null
          r2_multipart_id?: string | null
          r2_temp_key: string
          source_size_bytes?: number | null
          status?: string
          story_id: string
          updated_at?: string
          upload_expires_at: string
          user_id: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          declared_size_bytes?: number | null
          failure_reason?: string | null
          id?: string
          idempotency_key?: string | null
          part_size_bytes?: number | null
          parts?: Json
          parts_completed?: number
          parts_total?: number | null
          r2_multipart_id?: string | null
          r2_temp_key?: string
          source_size_bytes?: number | null
          status?: string
          story_id?: string
          updated_at?: string
          upload_expires_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "turismo_story_uploads_story_id_fkey"
            columns: ["story_id"]
            isOneToOne: false
            referencedRelation: "turismo_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turismo_story_uploads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turismo_story_uploads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      user_affinity_scores: {
        Row: {
          decayed_at: string
          dimension: string
          entity_count: number
          first_signal_at: string
          last_signal_at: string
          long_score: number
          negative_count: number
          short_score: number
          signal_count: number
          updated_at: string
          user_id: string
          value: string
        }
        Insert: {
          decayed_at?: string
          dimension: string
          entity_count?: number
          first_signal_at?: string
          last_signal_at?: string
          long_score?: number
          negative_count?: number
          short_score?: number
          signal_count?: number
          updated_at?: string
          user_id: string
          value: string
        }
        Update: {
          decayed_at?: string
          dimension?: string
          entity_count?: number
          first_signal_at?: string
          last_signal_at?: string
          long_score?: number
          negative_count?: number
          short_score?: number
          signal_count?: number
          updated_at?: string
          user_id?: string
          value?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_affinity_scores_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_affinity_scores_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      user_blocks: {
        Row: {
          blocked_id: string
          blocker_id: string
          created_at: string
          kind: string
          reason: string | null
        }
        Insert: {
          blocked_id: string
          blocker_id: string
          created_at?: string
          kind?: string
          reason?: string | null
        }
        Update: {
          blocked_id?: string
          blocker_id?: string
          created_at?: string
          kind?: string
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "user_blocks_blocked_id_fkey"
            columns: ["blocked_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_blocks_blocked_id_fkey"
            columns: ["blocked_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_blocks_blocker_id_fkey"
            columns: ["blocker_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_blocks_blocker_id_fkey"
            columns: ["blocker_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      user_content_preferences: {
        Row: {
          destination_cities: string[]
          destination_country_ids: string[]
          goals: string[]
          languages: string[]
          onboarded_at: string | null
          personalized_recommendations: boolean
          topics: string[]
          updated_at: string
          use_activity: boolean
          user_id: string
        }
        Insert: {
          destination_cities?: string[]
          destination_country_ids?: string[]
          goals?: string[]
          languages?: string[]
          onboarded_at?: string | null
          personalized_recommendations?: boolean
          topics?: string[]
          updated_at?: string
          use_activity?: boolean
          user_id: string
        }
        Update: {
          destination_cities?: string[]
          destination_country_ids?: string[]
          goals?: string[]
          languages?: string[]
          onboarded_at?: string | null
          personalized_recommendations?: boolean
          topics?: string[]
          updated_at?: string
          use_activity?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_content_preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_content_preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      user_follows: {
        Row: {
          created_at: string
          followed_id: string
          follower_id: string
        }
        Insert: {
          created_at?: string
          followed_id: string
          follower_id: string
        }
        Update: {
          created_at?: string
          followed_id?: string
          follower_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_follows_followed_id_fkey"
            columns: ["followed_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_follows_followed_id_fkey"
            columns: ["followed_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_follows_follower_id_fkey"
            columns: ["follower_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_follows_follower_id_fkey"
            columns: ["follower_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      user_intent_scores: {
        Row: {
          confidence: string
          country_id: string
          decayed_at: string
          entity_count: number
          first_signal_at: string
          intent_type: string
          last_signal_at: string
          negative_count: number
          score: number
          signal_count: number
          updated_at: string
          user_id: string
        }
        Insert: {
          confidence?: string
          country_id?: string
          decayed_at?: string
          entity_count?: number
          first_signal_at?: string
          intent_type: string
          last_signal_at?: string
          negative_count?: number
          score?: number
          signal_count?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          confidence?: string
          country_id?: string
          decayed_at?: string
          entity_count?: number
          first_signal_at?: string
          intent_type?: string
          last_signal_at?: string
          negative_count?: number
          score?: number
          signal_count?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_intent_scores_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_intent_scores_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      user_locations: {
        Row: {
          accuracy_meters: number | null
          captured_at: string
          client_country: string | null
          client_ip: string | null
          demand_id: string | null
          id: string
          latitude: number
          longitude: number
          source: string
          user_agent: string | null
          user_id: string
        }
        Insert: {
          accuracy_meters?: number | null
          captured_at?: string
          client_country?: string | null
          client_ip?: string | null
          demand_id?: string | null
          id?: string
          latitude: number
          longitude: number
          source?: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          accuracy_meters?: number | null
          captured_at?: string
          client_country?: string | null
          client_ip?: string | null
          demand_id?: string | null
          id?: string
          latitude?: number
          longitude?: number
          source?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_locations_demand_id_fkey"
            columns: ["demand_id"]
            isOneToOne: false
            referencedRelation: "compliance_demands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_locations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_locations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      user_negative_feedback: {
        Row: {
          created_at: string
          entity_kind: string | null
          expires_at: string | null
          key: string
          reason: string | null
          scope: string
          user_id: string
        }
        Insert: {
          created_at?: string
          entity_kind?: string | null
          expires_at?: string | null
          key: string
          reason?: string | null
          scope: string
          user_id: string
        }
        Update: {
          created_at?: string
          entity_kind?: string | null
          expires_at?: string | null
          key?: string
          reason?: string | null
          scope?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_negative_feedback_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_negative_feedback_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      user_path_state: {
        Row: {
          confidence: string
          created_at: string
          dismissed_at: string | null
          last_activity_at: string
          opened_at: string | null
          path_id: string
          score: number
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          confidence?: string
          created_at?: string
          dismissed_at?: string | null
          last_activity_at?: string
          opened_at?: string | null
          path_id: string
          score?: number
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          confidence?: string
          created_at?: string
          dismissed_at?: string | null
          last_activity_at?: string
          opened_at?: string | null
          path_id?: string
          score?: number
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_path_state_path_id_fkey"
            columns: ["path_id"]
            isOneToOne: false
            referencedRelation: "paths"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_path_state_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_path_state_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          ads_role: string | null
          financial_role: string | null
          role: string
          updated_at: string
          user_id: string
        }
        Insert: {
          ads_role?: string | null
          financial_role?: string | null
          role?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          ads_role?: string | null
          financial_role?: string | null
          role?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      video_posts: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          author_id: string | null
          business_id: string | null
          created_at: string | null
          description: string | null
          id: string
          title: string | null
          updated_at: string | null
          youtube_url: string
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          author_id?: string | null
          business_id?: string | null
          created_at?: string | null
          description?: string | null
          id?: string
          title?: string | null
          updated_at?: string | null
          youtube_url: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          author_id?: string | null
          business_id?: string | null
          created_at?: string | null
          description?: string | null
          id?: string
          title?: string | null
          updated_at?: string | null
          youtube_url?: string
        }
        Relationships: [
          {
            foreignKeyName: "video_posts_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "video_posts_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "video_posts_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "video_posts_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "video_posts_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      worker_action_log: {
        Row: {
          action: string
          created_at: string
          entity_id: string | null
          entity_type: string | null
          id: number
          permission: string
          worker_id: string
        }
        Insert: {
          action: string
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          id?: never
          permission: string
          worker_id: string
        }
        Update: {
          action?: string
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          id?: never
          permission?: string
          worker_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "worker_action_log_worker_id_fkey"
            columns: ["worker_id"]
            isOneToOne: false
            referencedRelation: "workers"
            referencedColumns: ["id"]
          },
        ]
      }
      worker_login_history: {
        Row: {
          id: number
          logged_in_at: string
          user_agent: string | null
          worker_id: string
        }
        Insert: {
          id?: never
          logged_in_at?: string
          user_agent?: string | null
          worker_id: string
        }
        Update: {
          id?: never
          logged_in_at?: string
          user_agent?: string | null
          worker_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "worker_login_history_worker_id_fkey"
            columns: ["worker_id"]
            isOneToOne: false
            referencedRelation: "workers"
            referencedColumns: ["id"]
          },
        ]
      }
      workers: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          permissions: Json
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id: string
          is_active?: boolean
          permissions?: Json
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          permissions?: Json
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "workers_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workers_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workers_id_fkey"
            columns: ["id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workers_id_fkey"
            columns: ["id"]
            isOneToOne: true
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workers_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workers_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      employee_financial_activity: {
        Row: {
          activity_date: string | null
          approvals_count: number | null
          category_code: string | null
          category_name_pt: string | null
          currency: string | null
          employee_id: string | null
          revenue_original: number | null
          revenue_usd: number | null
        }
        Relationships: [
          {
            foreignKeyName: "financial_transactions_currency_fkey"
            columns: ["currency"]
            isOneToOne: false
            referencedRelation: "financial_currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "financial_transactions_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_transactions_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      financial_charge_status: {
        Row: {
          amount_original: number | null
          amount_usd: number | null
          business_id: string | null
          category_id: string | null
          charge_id: string | null
          currency: string | null
          employee_id: string | null
          entity_id: string | null
          entity_type: string | null
          gross_paid_usd: number | null
          occurred_at: string | null
          outstanding_usd: number | null
          paid_original: number | null
          paid_usd: number | null
          period_id: string | null
          reversed_usd: number | null
          settlement_status: string | null
          subject_user_id: string | null
        }
        Relationships: [
          {
            foreignKeyName: "financial_transactions_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_transactions_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "financial_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_transactions_currency_fkey"
            columns: ["currency"]
            isOneToOne: false
            referencedRelation: "financial_currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "financial_transactions_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_transactions_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_transactions_period_id_fkey"
            columns: ["period_id"]
            isOneToOne: false
            referencedRelation: "financial_reporting_periods"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_transactions_subject_user_id_fkey"
            columns: ["subject_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_transactions_subject_user_id_fkey"
            columns: ["subject_user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles_private: {
        Row: {
          appointed_at: string | null
          appointed_by: string | null
          avatar_url: string | null
          bio: string | null
          birth_date: string | null
          community_visas: number | null
          continent: string | null
          country: string | null
          created_at: string | null
          current_city: string | null
          deactivated_until: string | null
          deactivation_reason: string | null
          email: string | null
          full_name: string | null
          gender: string | null
          id: string | null
          interests: string[] | null
          is_banned: boolean | null
          language: string | null
          leadership_city: string | null
          leadership_country_id: string | null
          origin_city: string | null
          origin_continent: string | null
          origin_country: string | null
          platform_role: string | null
          poster_url: string | null
          preferred_language: string | null
          profession: string | null
          role: string | null
          spoken_languages: string[] | null
          status: string | null
          theme: string | null
          username: string | null
        }
        Insert: {
          appointed_at?: string | null
          appointed_by?: string | null
          avatar_url?: string | null
          bio?: string | null
          birth_date?: string | null
          community_visas?: number | null
          continent?: string | null
          country?: string | null
          created_at?: string | null
          current_city?: string | null
          deactivated_until?: string | null
          deactivation_reason?: string | null
          email?: string | null
          full_name?: string | null
          gender?: string | null
          id?: string | null
          interests?: string[] | null
          is_banned?: boolean | null
          language?: string | null
          leadership_city?: string | null
          leadership_country_id?: string | null
          origin_city?: string | null
          origin_continent?: string | null
          origin_country?: string | null
          platform_role?: string | null
          poster_url?: string | null
          preferred_language?: string | null
          profession?: string | null
          role?: string | null
          spoken_languages?: string[] | null
          status?: string | null
          theme?: string | null
          username?: string | null
        }
        Update: {
          appointed_at?: string | null
          appointed_by?: string | null
          avatar_url?: string | null
          bio?: string | null
          birth_date?: string | null
          community_visas?: number | null
          continent?: string | null
          country?: string | null
          created_at?: string | null
          current_city?: string | null
          deactivated_until?: string | null
          deactivation_reason?: string | null
          email?: string | null
          full_name?: string | null
          gender?: string | null
          id?: string | null
          interests?: string[] | null
          is_banned?: boolean | null
          language?: string | null
          leadership_city?: string | null
          leadership_country_id?: string | null
          origin_city?: string | null
          origin_continent?: string | null
          origin_country?: string | null
          platform_role?: string | null
          poster_url?: string | null
          preferred_language?: string | null
          profession?: string | null
          role?: string | null
          spoken_languages?: string[] | null
          status?: string | null
          theme?: string | null
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_appointed_by_fkey"
            columns: ["appointed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_appointed_by_fkey"
            columns: ["appointed_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_leadership_country_id_fkey"
            columns: ["leadership_country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      add_coordinator: {
        Args: { p_city: string; p_country_id: string; p_user_id: string }
        Returns: Json
      }
      admin_business_review_stats: {
        Args: { p_bad_rating?: number; p_max_avg?: number }
        Returns: {
          avg_rating: number
          bad_reviews_count: number
          business_id: string
          business_name: string
          last_bad_at: string
          last_bad_comment: string
          logo_url: string
          owner_id: string
          owner_name: string
          reviews_count: number
          status: string
        }[]
      }
      admin_cancel_compliance: { Args: { p_demand_id: string }; Returns: Json }
      admin_dashboard_overview: { Args: never; Returns: Json }
      admin_grant_credits: {
        Args: { p_amount: number; p_reason: string; p_user_id: string }
        Returns: Json
      }
      admin_has_security_code: { Args: { p_key: string }; Returns: boolean }
      admin_request_compliance: {
        Args: { p_reason?: string; p_type: string; p_user_id: string }
        Returns: Json
      }
      admin_set_post_moderation: {
        Args: { p_code: string; p_enabled: boolean }
        Returns: Json
      }
      admin_mentoring_video_state: { Args: never; Returns: Json }
      admin_set_mentoring_video: {
        Args: { p_code?: string; p_enabled: boolean }
        Returns: Json
      }
      admin_set_security_code: {
        Args: { p_current_code?: string; p_key: string; p_new_code: string }
        Returns: Json
      }
      ads_access: { Args: never; Returns: Json }
      ads_account_summary: { Args: { p_account_id: string }; Returns: Json }
      ads_account_timeseries: {
        Args: { p_account_id: string; p_days?: number }
        Returns: Json
      }
      ads_admin_block_domain: {
        Args: { p_domain: string; p_reason: string }
        Returns: Json
      }
      ads_admin_confirm_manual_deposit: {
        Args: {
          p_deposit_id: string
          p_idempotency_key: string
          p_note?: string
          p_payer_reference: string
          p_payment_claim_id?: string
          p_received_cents: number
          p_received_currency: string
        }
        Returns: Json
      }
      ads_admin_list_manual_deposits: {
        Args: {
          p_limit?: number
          p_status?: string
        }
        Returns: Json
      }
      ads_admin_money: {
        Args: {
          p_account_id: string
          p_amount_cents: number
          p_direction: number
          p_idempotency_key: string
          p_reason: string
          p_type: string
        }
        Returns: Json
      }
      ads_admin_queue: { Args: never; Returns: Json }
      ads_admin_reject_manual_deposit: {
        Args: {
          p_deposit_id: string
          p_note: string
        }
        Returns: Json
      }
      ads_admin_require: { Args: { p_admin: boolean }; Returns: undefined }
      ads_admin_resolve_case: {
        Args: { p_case_id: string; p_note: string }
        Returns: Json
      }
      ads_admin_review_campaign: {
        Args: { p_campaign_id: string; p_decision: string; p_note: string }
        Returns: Json
      }
      ads_admin_review_verification: {
        Args: { p_approve: boolean; p_note: string; p_verification_id: string }
        Returns: Json
      }
      ads_admin_search_accounts: {
        Args: { p_limit?: number; p_query: string }
        Returns: Json
      }
      ads_admin_set_account_level: {
        Args: { p_account_id: string; p_level: string; p_note: string }
        Returns: Json
      }
      ads_admin_set_tier: {
        Args: { p_account_id: string; p_tier: string }
        Returns: Json
      }
      ads_admin_settings: { Args: never; Returns: Json }
      ads_admin_update_setting: {
        Args: { p_key: string; p_value: Json }
        Returns: Json
      }
      ads_attach_payment_session: {
        Args: { p_payment_id: string; p_session_id: string }
        Returns: undefined
      }
      ads_audit: {
        Args: {
          p_account_id: string
          p_action: string
          p_actor_kind?: string
          p_metadata?: Json
          p_target_id: string
          p_target_type: string
        }
        Returns: undefined
      }
      ads_begin_deposit: {
        Args: { p_account_id: string; p_amount_cents: number }
        Returns: Json
      }
      ads_billing_overview: { Args: { p_account_id: string }; Returns: Json }
      ads_bootstrap: { Args: never; Returns: Json }
      ads_campaign_report: {
        Args: { p_account_id: string; p_from: string; p_to: string }
        Returns: Json
      }
      ads_campaign_total_cents: {
        Args: {
          p_budget_cents: number
          p_budget_type: string
          p_end: string
          p_start: string
        }
        Returns: number
      }
      ads_can: {
        Args: { p_account_id: string; p_perm: string }
        Returns: boolean
      }
      ads_change_campaign_budget: {
        Args: {
          p_account_id: string
          p_budget_cents: number
          p_campaign_id: string
          p_expected_version: number
        }
        Returns: Json
      }
      ads_cancel_manual_deposit: {
        Args: {
          p_deposit_id: string
        }
        Returns: Json
      }
      ads_complete_deposit: {
        Args: {
          p_amount_cents: number
          p_currency: string
          p_payment_id: string
          p_payment_intent: string
          p_session_id: string
        }
        Returns: Json
      }
      ads_config: { Args: never; Returns: Json }
      ads_create_account: {
        Args: {
          p_advertiser_type: string
          p_business_page_id: string
          p_country_code?: string
          p_currency?: string
          p_name: string
        }
        Returns: Json
      }
      ads_destination_host: { Args: { p_url: string }; Returns: string }
      ads_domain_blocked: { Args: { p_host: string }; Returns: boolean }
      ads_end_campaign: {
        Args: { p_account_id: string; p_campaign_id: string }
        Returns: Json
      }
      ads_expire_deposit: { Args: { p_session_id: string }; Returns: undefined }
      ads_fail_deposit: {
        Args: {
          p_payment_id: string
        }
        Returns: undefined
      }
      ads_flag: { Args: { p_key: string }; Returns: boolean }
      ads_get_campaign: {
        Args: { p_account_id: string; p_campaign_id: string }
        Returns: Json
      }
      ads_hold_account: {
        Args: {
          p_kind: string
          p_payment_id: string
        }
        Returns: Json
      }
      ads_ingest_events: { Args: { p_events: Json }; Returns: Json }
      ads_invite_member: {
        Args: { p_account_id: string; p_email: string; p_role: string }
        Returns: Json
      }
      ads_is_admin: { Args: never; Returns: boolean }
      ads_is_staff: { Args: never; Returns: boolean }
      ads_leave_account: { Args: { p_account_id: string }; Returns: Json }
      ads_ledger_post: {
        Args: {
          p_account_id: string
          p_allow_negative?: boolean
          p_amount_cents: number
          p_campaign_id: string
          p_direction?: number
          p_event_id?: string
          p_idempotency_key: string
          p_reason?: string
          p_type: string
        }
        Returns: Json
      }
      ads_ledger_reconcile: {
        Args: never
        Returns: {
          ad_account_id: string
          campaign_id: string
          field: string
          from_entries: number
          projected: number
        }[]
      }
      ads_lifecycle_tick: { Args: never; Returns: Json }
      ads_list_ad_sets: { Args: { p_account_id: string }; Returns: Json }
      ads_list_ads: { Args: { p_account_id: string }; Returns: Json }
      ads_list_audit: {
        Args: { p_account_id: string; p_limit?: number }
        Returns: Json
      }
      ads_list_campaigns: {
        Args: {
          p_account_id: string
          p_limit?: number
          p_offset?: number
          p_status?: string
        }
        Returns: Json
      }
      ads_list_creatives: { Args: { p_account_id: string }; Returns: Json }
      ads_list_manual_deposits: {
        Args: {
          p_account_id: string
        }
        Returns: Json
      }
      ads_list_members: { Args: { p_account_id: string }; Returns: Json }
      ads_member_role: { Args: { p_account_id: string }; Returns: string }
      ads_normalize_targeting: { Args: { p_targeting: Json }; Returns: Json }
      ads_objective_allowed: {
        Args: { p_objective: string; p_tier: string }
        Returns: boolean
      }
      ads_permissions: { Args: { p_role: string }; Returns: Json }
      ads_policy_screen: { Args: { p_text: string }; Returns: Json }
      ads_record_payment_reversal: {
        Args: {
          p_kind: string
          p_payment_id: string
          p_provider_ref: string
          p_total_reversed_cents: number
        }
        Returns: Json
      }
      ads_record_spend: {
        Args: {
          p_amount_cents: number
          p_batch_id: string
          p_campaign_id: string
        }
        Returns: Json
      }
      ads_register_media_asset: {
        Args: {
          p_account_id: string
          p_byte_size: number
          p_height: number
          p_media_key: string
          p_media_type: string
          p_sha256: string
          p_user_id: string
          p_width: number
        }
        Returns: Json
      }
      ads_release_remaining: {
        Args: { p_campaign_id: string; p_key: string; p_reason: string }
        Returns: number
      }
      ads_report: {
        Args: {
          p_account_id: string
          p_campaign_id?: string
          p_from: string
          p_placement?: string
          p_to: string
        }
        Returns: Json
      }
      ads_request_manual_deposit: {
        Args: {
          p_account_id: string
          p_amount_cents: number
          p_note?: string
        }
        Returns: Json
      }
      ads_request_verification: {
        Args: {
          p_account_id: string
          p_country_code: string
          p_legal_name: string
          p_registration_number: string
          p_requested_level: string
          p_website_url: string
        }
        Returns: Json
      }
      ads_require: {
        Args: { p_account_id: string; p_perm: string }
        Returns: string
      }
      ads_respond_invitation: {
        Args: { p_accept: boolean; p_invitation_id: string }
        Returns: Json
      }
      ads_revoke_invitation: {
        Args: { p_account_id: string; p_invitation_id: string }
        Returns: Json
      }
      ads_role_allows: {
        Args: { p_perm: string; p_role: string }
        Returns: boolean
      }
      ads_rollup_delivery: { Args: never; Returns: Json }
      ads_save_campaign: {
        Args: {
          p_account_id: string
          p_campaign_id: string
          p_draft: Json
          p_expected_version: number
        }
        Returns: Json
      }
      ads_save_creative: {
        Args: {
          p_account_id: string
          p_creative_id: string
          p_cta: string
          p_destination_url: string
          p_headline: string
          p_media_asset_id: string
          p_name: string
          p_primary_text: string
        }
        Returns: Json
      }
      ads_set_campaign_paused: {
        Args: { p_account_id: string; p_campaign_id: string; p_paused: boolean }
        Returns: Json
      }
      ads_set_member_role: {
        Args: { p_account_id: string; p_role: string; p_user_id: string }
        Returns: Json
      }
      ads_setting_int: {
        Args: { p_default: number; p_key: string }
        Returns: number
      }
      ads_sso_issue: {
        Args: { p_challenge: string; p_code_hash: string }
        Returns: Json
      }
      ads_sso_redeem: {
        Args: { p_code_hash: string; p_verifier_challenge: string }
        Returns: Json
      }
      ads_submit_campaign: {
        Args: {
          p_account_id: string
          p_campaign_id: string
          p_expected_version: number
        }
        Returns: Json
      }
      ads_type_is_high_risk: { Args: { p_type: string }; Returns: boolean }
      ads_update_account: {
        Args: { p_account_id: string; p_country_code?: string; p_name: string }
        Returns: Json
      }
      ads_withdraw_campaign: {
        Args: { p_account_id: string; p_campaign_id: string }
        Returns: Json
      }
      ai_admin_activate_subscription: {
        Args: {
          p_cycles?: number
          p_note?: string
          p_payment_claim_id?: string
          p_plan_id: string
          p_request_id?: string
          p_user_id: string
        }
        Returns: Json
      }
      ai_admin_cancel_subscription: {
        Args: { p_reason?: string; p_user_id: string }
        Returns: Json
      }
      ai_admin_fulfill_credit_purchase: {
        Args: {
          p_note?: string
          p_package_id: string
          p_request_id?: string
          p_user_id: string
        }
        Returns: Json
      }
      ai_admin_reject_credit_request: {
        Args: { p_note?: string; p_request_id: string }
        Returns: Json
      }
      ai_admin_reject_request: {
        Args: { p_note?: string; p_request_id: string }
        Returns: Json
      }
      ai_admin_set_plan_active: {
        Args: { p_active: boolean; p_plan_id: string }
        Returns: Json
      }
      ai_admin_update_settings: {
        Args: {
          p_credit_value_usd: number
          p_max_input_tokens?: number
          p_max_output_tokens?: number
          p_reservation_ttl_minutes?: number
        }
        Returns: Json
      }
      ai_admin_upsert_model_price: {
        Args: {
          p_input_usd_per_mtok: number
          p_is_active?: boolean
          p_label: string
          p_model_id: string
          p_output_usd_per_mtok: number
        }
        Returns: Json
      }
      ai_admin_upsert_plan: {
        Args: {
          p_billing_interval?: string
          p_code: string
          p_currency: string
          p_description_en?: string
          p_description_pt?: string
          p_id: string
          p_included_credits?: number
          p_is_active?: boolean
          p_is_default?: boolean
          p_name: string
          p_perks_en?: string
          p_perks_pt?: string
          p_price_amount: number
          p_session_limit: number
          p_session_window_hours?: number
          p_sort_order?: number
          p_weekly_advanced_limit: number
          p_weekly_limit: number
        }
        Returns: Json
      }
      ai_admin_usage_status: { Args: { p_user_id: string }; Returns: Json }
      ai_begin_turn: {
        Args: {
          p_estimated_input_tokens: number
          p_feature: string
          p_max_output_tokens: number
          p_model_id: string
        }
        Returns: Json
      }
      ai_can_manage: { Args: never; Returns: boolean }
      ai_cancel_my_credit_request: { Args: never; Returns: Json }
      ai_cancel_my_request: { Args: never; Returns: Json }
      ai_credits_for_tokens: {
        Args: {
          p_input_tokens: number
          p_model_id: string
          p_output_tokens: number
        }
        Returns: number
      }
      ai_my_usage_status: { Args: never; Returns: Json }
      ai_plan_cycle_months: {
        Args: { p_billing_interval: string }
        Returns: number
      }
      ai_release_turn: {
        Args: { p_reason?: string; p_reservation_id: string }
        Returns: Json
      }
      ai_request_credit_purchase: {
        Args: { p_note?: string; p_package_id: string }
        Returns: Json
      }
      ai_request_subscription: {
        Args: { p_cycles?: number; p_note?: string; p_plan_id: string }
        Returns: Json
      }
      ai_return_reserved_units: {
        Args: {
          p_reason: string
          p_reservation: Database["public"]["Tables"]["ai_turn_reservations"]["Row"]
          p_units: number
        }
        Returns: undefined
      }
      ai_settle_expired_turns: { Args: { p_user_id: string }; Returns: number }
      ai_settle_turn: {
        Args: {
          p_input_tokens: number
          p_model_id?: string
          p_output_tokens: number
          p_prompt_version?: string
          p_reservation_id: string
          p_tokens_estimated?: boolean
        }
        Returns: Json
      }
      ai_usage_state: { Args: { p_user_id: string }; Returns: Json }
      appoint_national_leader: {
        Args: { p_country_id: string; p_user_id: string }
        Returns: Json
      }
      availability_get: { Args: never; Returns: Json }
      availability_save: { Args: { p_payload: Json }; Returns: Json }
      block_user: {
        Args: { p_kind?: string; p_reason?: string; p_user_id: string }
        Returns: Json
      }
      booking_cancel: {
        Args: { p_booking_id: string; p_reason?: string | null }
        Returns: Json
      }
      booking_create: {
        Args: {
          p_customer_time_zone?: string | null
          p_mode: string
          p_note?: string | null
          p_service_id: string
          p_starts_at: string
        }
        Returns: Json
      }
      booking_decide: {
        Args: { p_booking_id: string; p_decision: string; p_reason?: string | null }
        Returns: Json
      }
      booking_list: {
        Args: {
          p_as?: string | null
          p_counterpart?: string | null
          p_cursor?: string | null
          p_limit?: number
          p_scope?: string | null
        }
        Returns: Json
      }
      booking_menu: {
        Args: { p_business_id: string }
        Returns: Json
      }
      cancel_my_registration: {
        Args: { p_registration_id: string }
        Returns: Json
      }
      checkin_participant: {
        Args: { p_code?: string; p_registration_id: string }
        Returns: Json
      }
      claim_free_coins: { Args: never; Returns: Json }
      cleanup_expired_polls: { Args: never; Returns: undefined }
      community_assign_role: {
        Args: {
          p_city?: string
          p_country_id?: string
          p_event_id?: string
          p_role: string
          p_user_id: string
        }
        Returns: Json
      }
      community_audit_list: {
        Args: {
          p_city?: string
          p_country_id?: string
          p_limit?: number
          p_offset?: number
        }
        Returns: {
          action: string
          actor_id: string
          actor_name: string
          actor_role: string
          audit_id: number
          city: string
          created_at: string
          event_id: string
          new_state: Json
          outcome: string
          previous_state: Json
          target_id: string
          target_name: string
          target_resource: string
          target_user_id: string
          total_count: number
        }[]
      }
      community_audit_write: {
        Args: {
          p_action: string
          p_city?: string
          p_country_id?: string
          p_event_id?: string
          p_new_state?: Json
          p_outcome?: string
          p_previous_state?: Json
          p_target_id?: string
          p_target_resource?: string
          p_target_user_id?: string
        }
        Returns: undefined
      }
      community_can: {
        Args: {
          p_city?: string
          p_country_id?: string
          p_event_id?: string
          p_permission: string
        }
        Returns: boolean
      }
      community_chapter_for_city: {
        Args: { p_city: string; p_community_id: string }
        Returns: string
      }
      community_cities: {
        Args: { p_country_id: string }
        Returns: {
          city: string
          city_key: string
          city_leaders: number
          events: number
          members: number
        }[]
      }
      community_city_key: { Args: { p_city: string }; Returns: string }
      community_communications_list: {
        Args: {
          p_city?: string
          p_country_id: string
          p_limit?: number
          p_offset?: number
        }
        Returns: {
          actor_name: string
          body: string
          city: string
          communication_id: string
          created_at: string
          event_id: string
          event_title: string
          recipient_count: number
          scope: string
          subject: string
          total_count: number
        }[]
      }
      community_context: { Args: never; Returns: Json }
      community_contribution_totals: {
        Args: { p_city?: string; p_country_id?: string; p_event_id?: string }
        Returns: Json
      }
      community_contributions_list: {
        Args: {
          p_city?: string
          p_country_id?: string
          p_event_id?: string
          p_limit?: number
          p_offset?: number
          p_status?: string
        }
        Returns: {
          amount: number
          avatar_url: string
          confirmed_at: string
          confirmed_by_name: string
          contribution_id: string
          currency: string
          event_city: string
          event_date: string
          event_id: string
          event_title: string
          full_name: string
          note: string
          status: string
          total_count: number
          user_id: string
          username: string
          void_reason: string
          voided_at: string
        }[]
      }
      community_create_incident: {
        Args: {
          p_category: string
          p_city?: string
          p_country_id: string
          p_description: string
          p_event_id?: string
          p_severity?: string
          p_subject_user_id?: string
          p_title: string
        }
        Returns: Json
      }
      community_create_report: {
        Args: {
          p_challenges?: string
          p_city?: string
          p_country_id: string
          p_feedback?: string
          p_needs?: string
          p_period_end?: string
          p_period_start?: string
          p_priorities?: string
          p_problems?: string
          p_recommendations?: string
          p_report_type: string
          p_submit?: boolean
          p_title: string
        }
        Returns: Json
      }
      community_event_participants: {
        Args: {
          p_event_id: string
          p_limit?: number
          p_offset?: number
          p_status?: string
        }
        Returns: {
          avatar_url: string
          checkin_at: string
          full_name: string
          registered_at: string
          registration_id: string
          status: string
          total_count: number
          user_id: string
          username: string
        }[]
      }
      community_events: {
        Args: {
          p_city?: string
          p_country_id: string
          p_limit?: number
          p_offset?: number
          p_search?: string
          p_timeframe?: string
        }
        Returns: {
          attendance_rate: number
          category: string
          city: string
          confirmed_participants: number
          end_time: string
          event_date: string
          event_id: string
          max_participants: number
          no_shows: number
          organizer_id: string
          organizer_name: string
          qr_attendances: number
          registered: number
          start_time: string
          title: string
          total_count: number
        }[]
      }
      community_help_admin_set_currency_limit: {
        Args: {
          p_currency: string
          p_max_target_amount: number
          p_min_target_amount: number
        }
        Returns: Json
      }
      community_help_admin_update_settings: {
        Args: {
          p_creation_cooldown_hours: number
          p_default_max_target: number
          p_default_min_target: number
          p_max_active_requests_per_member: number
          p_platform_fee_bps: number
        }
        Returns: Json
      }
      community_help_calculate_split: {
        Args: { p_fee_bps?: number; p_gross_amount: number }
        Returns: {
          beneficiary_amount: number
          platform_amount: number
          platform_fee_bps: number
        }[]
      }
      community_help_cancel: {
        Args: { p_reason?: string; p_request_id: string }
        Returns: Json
      }
      community_help_close: { Args: { p_request_id: string }; Returns: Json }
      community_help_confirm_contribution: {
        Args: { p_contribution_id: string; p_note?: string }
        Returns: Json
      }
      community_help_confirm_resolution: {
        Args: { p_decision: string; p_request_id: string }
        Returns: Json
      }
      community_help_contribute: {
        Args: {
          p_amount: number
          p_idempotency_key: string
          p_request_id: string
        }
        Returns: Json
      }
      community_help_create_draft: {
        Args: {
          p_category: string
          p_category_other?: string
          p_country_id: string
          p_currency: string
          p_description: string
          p_local_chapter_id: string
          p_objective: string
          p_target_amount: number
          p_title: string
        }
        Returns: Json
      }
      community_help_delete: {
        Args: { p_reason?: string; p_request_id: string }
        Returns: Json
      }
      community_help_detail: { Args: { p_request_id: string }; Returns: Json }
      community_help_leader_queue: {
        Args: {
          p_city?: string
          p_country_id?: string
          p_limit?: number
          p_offset?: number
          p_status?: string
        }
        Returns: {
          category: string
          category_other: string
          city: string
          confirmed_gross: number
          contributor_count: number
          country_name: string
          created_at: string
          currency: string
          description: string
          fulfillment_stage: string
          id: string
          leader_note: string
          objective: string
          progress_pct: number
          rejection_reason: string
          requester_avatar_url: string
          requester_id: string
          requester_name: string
          requester_trust_count: number
          requester_username: string
          reviewed_at: string
          reviewed_by_name: string
          status: string
          submitted_at: string
          suspension_reason: string
          target_amount: number
          title: string
          total_count: number
        }[]
      }
      community_help_my_participation: { Args: never; Returns: Json }
      community_help_my_requests: {
        Args: never
        Returns: {
          category: string
          category_other: string
          city: string
          confirmed_gross: number
          contributor_count: number
          country_name: string
          created_at: string
          currency: string
          delete_reason: string
          deleted_at: string
          fulfillment_stage: string
          id: string
          progress_pct: number
          rejection_reason: string
          reviewed_at: string
          status: string
          submitted_at: string
          suspension_reason: string
          target_amount: number
          title: string
        }[]
      }
      community_help_notify_leaders: {
        Args: {
          p_city: string
          p_content: string
          p_country_id: string
          p_dedupe_prefix: string
          p_link: string
          p_title: string
          p_type: string
        }
        Returns: undefined
      }
      community_help_notify_user: {
        Args: {
          p_content: string
          p_dedupe_key: string
          p_link: string
          p_title: string
          p_type: string
          p_user_id: string
        }
        Returns: undefined
      }
      community_help_pending_contributions: {
        Args: {
          p_city?: string
          p_country_id?: string
          p_limit?: number
          p_offset?: number
        }
        Returns: {
          amount: number
          avatar_url: string
          contribution_id: string
          currency: string
          declared_at: string
          full_name: string
          help_request_id: string
          help_request_title: string
          total_count: number
          user_id: string
          username: string
        }[]
      }
      community_help_public_list: {
        Args: {
          p_category?: string
          p_country_id?: string
          p_limit?: number
          p_local_chapter_id?: string
          p_offset?: number
        }
        Returns: {
          category: string
          category_other: string
          city: string
          confirmed_gross: number
          contributor_count: number
          country_name: string
          created_at: string
          currency: string
          description: string
          fulfillment_stage: string
          id: string
          progress_pct: number
          requester_avatar_url: string
          requester_id: string
          requester_name: string
          requester_trust_count: number
          requester_username: string
          reviewed_at: string
          status: string
          target_amount: number
          title: string
          total_count: number
        }[]
      }
      community_help_reject_contribution: {
        Args: { p_contribution_id: string; p_reason: string }
        Returns: Json
      }
      community_help_restore: { Args: { p_request_id: string }; Returns: Json }
      community_help_review: {
        Args: { p_decision: string; p_note?: string; p_request_id: string }
        Returns: Json
      }
      community_help_submit: { Args: { p_request_id: string }; Returns: Json }
      community_help_suspend: {
        Args: { p_reason: string; p_request_id: string }
        Returns: Json
      }
      community_help_sync_content_tag: {
        Args: { p_request_id: string }
        Returns: undefined
      }
      community_help_update_draft: {
        Args: {
          p_category: string
          p_category_other?: string
          p_country_id: string
          p_currency: string
          p_description: string
          p_local_chapter_id: string
          p_objective: string
          p_request_id: string
          p_target_amount: number
          p_title: string
        }
        Returns: Json
      }
      community_help_update_stage: {
        Args: { p_request_id: string; p_stage: string }
        Returns: Json
      }
      community_help_validate_target: {
        Args: { p_currency: string; p_target_amount: number }
        Returns: undefined
      }
      community_id_for_country: {
        Args: { p_country_id: string }
        Returns: string
      }
      community_incidents_list: {
        Args: {
          p_city?: string
          p_country_id: string
          p_limit?: number
          p_offset?: number
          p_status?: string
        }
        Returns: {
          category: string
          city: string
          created_at: string
          description: string
          event_id: string
          event_title: string
          incident_id: string
          reporter_name: string
          resolution: string
          severity: string
          status: string
          subject_name: string
          subject_user_id: string
          title: string
          total_count: number
          updated_at: string
        }[]
      }
      community_is_organizer_of: {
        Args: { p_event_id: string }
        Returns: boolean
      }
      community_led_cities: {
        Args: { p_country_id: string }
        Returns: {
          city: string
        }[]
      }
      community_may_change_leadership: {
        Args: {
          p_new_city: string
          p_new_country: string
          p_new_role: string
          p_old_city: string
          p_old_country: string
          p_old_role: string
        }
        Returns: boolean
      }
      community_member_detail: {
        Args: { p_city?: string; p_country_id: string; p_user_id: string }
        Returns: Json
      }
      community_member_ids: {
        Args: { p_city_key: string; p_country_id: string }
        Returns: {
          user_id: string
        }[]
      }
      community_members: {
        Args: {
          p_city?: string
          p_country_id: string
          p_limit?: number
          p_offset?: number
          p_search?: string
          p_sort?: string
          p_status?: string
        }
        Returns: {
          avatar_url: string
          city: string
          community_role: string
          community_status: string
          confirmed_participations: number
          country: string
          events_joined: number
          full_name: string
          last_community_activity: string
          member_since: string
          qr_attendances: number
          total_count: number
          user_id: string
          username: string
        }[]
      }
      community_overview: {
        Args: { p_city?: string; p_country_id?: string }
        Returns: Json
      }
      community_pending_participations: {
        Args: {
          p_city?: string
          p_country_id?: string
          p_event_id?: string
          p_limit?: number
          p_offset?: number
        }
        Returns: {
          avatar_url: string
          currency: string
          declared_amount: number
          event_city: string
          event_date: string
          event_id: string
          event_title: string
          full_name: string
          registration_id: string
          requested_at: string
          total_count: number
          user_id: string
          username: string
        }[]
      }
      community_rate_limit: {
        Args: { p_action: string; p_max: number; p_window_seconds: number }
        Returns: undefined
      }
      community_reports_list: {
        Args: {
          p_city?: string
          p_country_id: string
          p_limit?: number
          p_offset?: number
        }
        Returns: {
          author_name: string
          challenges: string
          city: string
          created_at: string
          feedback: string
          needs: string
          period_end: string
          period_start: string
          priorities: string
          problems: string
          recommendations: string
          report_id: string
          report_type: string
          stats: Json
          status: string
          submitted_at: string
          title: string
          total_count: number
        }[]
      }
      community_resolve_scope: {
        Args: { p_city?: string; p_country_id?: string; p_permission: string }
        Returns: {
          city: string
          country_id: string
        }[]
      }
      community_review_participation: {
        Args: { p_decision: string; p_note?: string; p_registration_id: string }
        Returns: Json
      }
      community_revoke_role: {
        Args: {
          p_country_id?: string
          p_event_id?: string
          p_role: string
          p_user_id: string
        }
        Returns: Json
      }
      community_role: { Args: never; Returns: string }
      community_role_grants: {
        Args: { p_permission: string; p_role: string }
        Returns: boolean
      }
      community_scope_city_key: { Args: never; Returns: string }
      community_scope_country: { Args: never; Returns: string }
      community_scope_of: {
        Args: { p_chapter_id: string; p_community_id: string }
        Returns: {
          city: string
          city_key: string
          country_id: string
        }[]
      }
      community_send_communication: {
        Args: {
          p_body: string
          p_city?: string
          p_country_id?: string
          p_event_id?: string
          p_scope: string
          p_subject: string
        }
        Returns: Json
      }
      community_set_member_status: {
        Args: {
          p_city?: string
          p_country_id?: string
          p_reason?: string
          p_status: string
          p_user_id: string
        }
        Returns: Json
      }
      community_team: {
        Args: { p_city?: string; p_country_id: string }
        Returns: {
          assigned_at: string
          assignment_id: string
          avatar_url: string
          city: string
          event_id: string
          event_title: string
          full_name: string
          revoked_at: string
          role: string
          status: string
          user_id: string
          username: string
        }[]
      }
      community_update_incident: {
        Args: {
          p_incident_id: string
          p_note?: string
          p_resolution?: string
          p_status: string
        }
        Returns: Json
      }
      community_void_contribution: {
        Args: { p_contribution_id: string; p_reason: string }
        Returns: Json
      }
      configure_platform_table_security: {
        Args: { enable_rls_by_default?: boolean; target_table: unknown }
        Returns: undefined
      }
      consume_ai_usage: { Args: { p_feature: string }; Returns: Json }
      create_booking_reminders: { Args: never; Returns: undefined }
      create_journey_document_reminders: { Args: never; Returns: undefined }
      create_poll: {
        Args: {
          p_allow_multiple: boolean
          p_expires_at: string
          p_options: string[]
          p_post_id: string
          p_question: string
          p_story_id: string
        }
        Returns: string
      }
      current_user_id: { Args: never; Returns: string }
      dating_discover: {
        Args: { p_limit?: number; p_offset?: number }
        Returns: Json
      }
      dating_matches: { Args: never; Returns: Json }
      deduct_ai_credits: { Args: { p_feature: string }; Returns: Json }
      delete_expired_topics: { Args: never; Returns: undefined }
      delete_expired_turism_post: { Args: never; Returns: number }
      delete_poll: { Args: { p_poll_id: string }; Returns: Json }
      dispatch_notification_email: {
        Args: { p_notification_id: string }
        Returns: undefined
      }
      dispatch_pending_notification_emails: { Args: never; Returns: undefined }
      employee_close_shift: { Args: never; Returns: Json }
      employee_open_shift: { Args: never; Returns: Json }
      event_notification_params: { Args: { p_event_id: string }; Returns: Json }
      feed_viewer_overlay: {
        Args: {
          p_author_ids: string[]
          p_post_ids: string[]
          p_rank_limit?: number
          p_story_rank_limit?: number
        }
        Returns: Json
      }
      fin_audit: {
        Args: {
          p_action: string
          p_entity_id: string
          p_entity_type: string
          p_metadata?: Json
        }
        Returns: undefined
      }
      fin_billing_interval_step: {
        Args: { p_interval: string }
        Returns: string
      }
      fin_can_manage: { Args: never; Returns: boolean }
      fin_can_moderate: { Args: never; Returns: boolean }
      fin_can_view: { Args: never; Returns: boolean }
      fin_category_breakdown: {
        Args: { p_from?: string; p_to?: string }
        Returns: {
          category_code: string
          category_name_en: string
          category_name_pt: string
          charge_count: number
          confirmed_usd: number
          gross_usd: number
          pending_usd: number
        }[]
      }
      fin_create_payment_claim: {
        Args: {
          p_amount: number
          p_bank_account_id: string
          p_category_code?: string
          p_currency: string
          p_note?: string
          p_reference?: string
        }
        Returns: Json
      }
      fin_current_period_id: { Args: never; Returns: string }
      fin_deactivate_pricing_plan: {
        Args: { p_plan_id: string; p_security_code: string }
        Returns: Json
      }
      fin_employee_performance: {
        Args: { p_employee_id?: string; p_from?: string; p_to?: string }
        Returns: {
          approvals_count: number
          employee_id: string
          revenue_usd: number
        }[]
      }
      fin_employee_roster: {
        Args: never
        Returns: {
          avatar_url: string
          employee_id: string
          financial_role: string
          full_name: string
          month_approvals: number
          month_revenue_usd: number
          shift_closed_at: string
          shift_opened_at: string
          shift_status: string
          today_approvals: number
          today_revenue_usd: number
          week_approvals: number
          week_revenue_usd: number
        }[]
      }
      fin_is_ceo: { Args: never; Returns: boolean }
      fin_log_payment_instructions_shown: {
        Args: { p_bank_account_id: string }
        Returns: undefined
      }
      fin_my_payment_references: { Args: never; Returns: Json }
      fin_my_rank: { Args: never; Returns: number }
      fin_pending_approval_modules: {
        Args: never
        Returns: {
          module: string
          pending_count: number
        }[]
      }
      fin_process_recurring_billing: { Args: never; Returns: Json }
      fin_record: {
        Args: {
          p_amount?: number
          p_approval_action?: string
          p_billing_interval?: string
          p_business_id?: string
          p_category_code: string
          p_currency?: string
          p_description?: string
          p_employee_id?: string
          p_entity_id?: string
          p_entity_type?: string
          p_idempotency_key: string
          p_kind: string
          p_metadata?: Json
          p_reverses?: string
          p_settles?: string
          p_subject_user_id?: string
        }
        Returns: string
      }
      fin_refund_payment_claim: {
        Args: { p_claim_id: string; p_reason?: string }
        Returns: Json
      }
      fin_reject_payment_claim: {
        Args: { p_claim_id: string; p_note?: string }
        Returns: Json
      }
      fin_reorder_bank_accounts: {
        Args: { p_ordered_ids: string[] }
        Returns: Json
      }
      fin_reset_period: {
        Args: {
          p_new_period_name?: string
          p_reason?: string
          p_security_code: string
        }
        Returns: Json
      }
      fin_revenue_by_currency: {
        Args: { p_from?: string; p_to?: string }
        Returns: {
          charge_count: number
          currency: string
          gross_original: number
          gross_usd: number
        }[]
      }
      fin_revenue_by_employee: {
        Args: { p_from?: string; p_limit?: number; p_to?: string }
        Returns: {
          approvals_count: number
          avatar_url: string
          employee_id: string
          full_name: string
          revenue_usd: number
        }[]
      }
      fin_revenue_summary: {
        Args: { p_from?: string; p_to?: string }
        Returns: Json
      }
      fin_revenue_timeseries: {
        Args: { p_bucket?: string; p_from: string; p_to: string }
        Returns: {
          bucket: string
          charge_count: number
          confirmed_usd: number
          gross_usd: number
        }[]
      }
      fin_role_rank: { Args: { p_role: string }; Returns: number }
      fin_set_bank_account_active: {
        Args: { p_active: boolean; p_id: string; p_security_code: string }
        Returns: Json
      }
      fin_set_billing_status: {
        Args: { p_business_id: string; p_status: string }
        Returns: Json
      }
      fin_set_category_active: {
        Args: { p_active: boolean; p_category_id: string }
        Returns: Json
      }
      fin_set_employee_role: {
        Args: { p_role: string; p_user_id: string }
        Returns: Json
      }
      fin_set_exchange_rate: {
        Args: { p_currency: string; p_rate: number; p_source?: string }
        Returns: Json
      }
      fin_set_payment_assistance: {
        Args: { p_active: boolean; p_user_id: string }
        Returns: Json
      }
      fin_set_pricing_plan: {
        Args: {
          p_amount: number
          p_billing_interval: string
          p_category_code: string
          p_currency: string
          p_effective_from?: string
          p_grace_days: number
          p_name: string
          p_security_code: string
        }
        Returns: Json
      }
      fin_set_real_payment_notices: {
        Args: { p_code: string; p_enabled: boolean }
        Returns: Json
      }
      fin_start_billing_cycle: {
        Args: { p_business_id: string }
        Returns: string
      }
      fin_list_pay_assets: {
        Args: Record<string, never>
        Returns: {
          id: string
          symbol: string
          name: string
          is_active: boolean
          sort_order: number
        }[]
      }
      fin_list_pay_networks: {
        Args: Record<string, never>
        Returns: {
          id: string
          asset_id: string
          name: string
          chain_kind: string
          address: string
          qr_asset: string | null
          is_active: boolean
          sort_order: number
        }[]
      }
      fin_set_crypto_asset_active: {
        Args: { p_active: boolean; p_id: string; p_security_code: string }
        Returns: Json
      }
      fin_set_crypto_network_active: {
        Args: { p_active: boolean; p_id: string; p_security_code: string }
        Returns: Json
      }
      fin_upsert_crypto_asset: {
        Args: { p_id: string | null; p_name: string; p_security_code: string; p_symbol: string }
        Returns: Json
      }
      fin_upsert_crypto_network: {
        Args: {
          p_address: string
          p_asset_id: string
          p_chain_kind: string
          p_id: string | null
          p_name: string
          p_qr_asset: string | null
          p_security_code: string
        }
        Returns: Json
      }
      fin_upsert_bank_account: {
        Args: {
          p_account_holder: string
          p_account_number: string
          p_bank_name: string
          p_country: string
          p_currency: string
          p_id: string
          p_instructions: string
          p_security_code: string
        }
        Returns: Json
      }
      fin_upsert_category: {
        Args: {
          p_code: string
          p_description?: string
          p_entity_type?: string
          p_is_recurring?: boolean
          p_name_en: string
          p_name_pt: string
        }
        Returns: Json
      }
      fin_usd_rate: {
        Args: { p_at?: string; p_currency: string }
        Returns: number
      }
      fin_verify_payment_claim: {
        Args: {
          p_category_code: string
          p_claim_id: string
          p_confirmed_amount?: number
          p_confirmed_currency?: string
          p_note?: string
        }
        Returns: Json
      }
      follow_user: { Args: { p_user_id: string }; Returns: Json }
      fulfill_gps_demand: {
        Args: { p_accuracy?: number; p_latitude: number; p_longitude: number }
        Returns: Json
      }
      fulfill_photo_demand: {
        Args: { p_avatar_url: string; p_evidence_path: string }
        Returns: Json
      }
      generate_business_public_id: { Args: never; Returns: string }
      get_cached_business_suggestions: {
        Args: { p_business_id: string }
        Returns: Json
      }
      get_cached_feed_page: {
        Args: { p_page?: number; p_turismo_cursor?: string }
        Returns: Json
      }
      get_cached_profile_view: { Args: { p_profile_id: string }; Returns: Json }
      get_nearby_geo_pins: {
        Args: {
          p_latitude: number
          p_longitude: number
          p_radius_meters?: number
        }
        Returns: {
          accuracy: number
          altitude: number
          anchor_id: string
          author_avatar_url: string
          author_name: string
          author_username: string
          category: string
          created_at: string
          dislike_count: number
          distance_meters: number
          expires_at: string
          heading: number
          id: string
          latitude: number
          like_count: number
          longitude: number
          message: string
          pitch: number
          roll: number
          title: string
          tracking_mode: string
          updated_at: string
          user_id: string
          user_reaction: string
          visibility: string
        }[]
      }
      get_nearby_turismo_stories: {
        Args: {
          p_latitude: number
          p_longitude: number
          p_radius_meters?: number
        }
        Returns: {
          author_avatar_url: string
          author_name: string
          created_at: string
          description: string
          distance_meters: number
          expires_at: string
          id: string
          latitude: number
          longitude: number
          media_url: string
          reactions_count: number
          user_id: string
          views_count: number
        }[]
      }
      get_paginated_turismo_posts: {
        Args: { p_cursor?: string; p_limit?: number }
        Returns: {
          avatar_url: string
          background_id: string
          created_at: string
          description: string
          duration_seconds: number
          expires_at: string
          full_name: string
          height: number
          help_request_id: string
          id: string
          media_type: string
          media_url: string
          poster_path: string
          reactions_count: number
          user_id: string
          video_path: string
          views_count: number
          width: number
        }[]
      }
      get_poll_results: { Args: { p_poll_id: string }; Returns: Json }
      get_profile_by_id: { Args: { p_user_id: string }; Returns: Json }
      get_story_comments: {
        Args: { p_story_id: string }
        Returns: {
          author_id: string
          avatar_url: string
          content: string
          created_at: string
          full_name: string
          id: string
          likes_count: number
          parent_id: string
        }[]
      }
      get_turismo_post_by_id: {
        Args: { p_post_id: string }
        Returns: {
          avatar_url: string
          background_id: string
          created_at: string
          description: string
          duration_seconds: number
          expires_at: string
          full_name: string
          height: number
          id: string
          media_type: string
          media_url: string
          poster_path: string
          reactions_count: number
          user_id: string
          video_path: string
          views_count: number
          width: number
        }[]
      }
      get_turismo_post_viewers: {
        Args: { p_post_id: string }
        Returns: {
          avatar_url: string
          full_name: string
          viewed_at: string
          viewer_id: string
        }[]
      }
      get_user_stats: { Args: { p_user_id: string }; Returns: Json }
      group_topic_message_counts: {
        Args: { p_group_id: string }
        Returns: {
          message_count: number
          topic_id: string | null
        }[]
      }
      has_pending_compliance: { Args: never; Returns: boolean }
      hub_add_client_note: {
        Args: { p_body: string; p_client_id: string }
        Returns: Json
      }
      hub_analytics: { Args: never; Returns: Json }
      hub_client_detail: { Args: { p_client_id: string }; Returns: Json }
      hub_clients: {
        Args: {
          p_limit?: number
          p_offset?: number
          p_search?: string
          p_stage?: string
        }
        Returns: {
          avatar_url: string
          bookings_pending: number
          bookings_total: number
          client_id: string
          full_name: string
          last_interaction_at: string
          next_appointment_at: string
          note_count: number
          stage: string
        }[]
      }
      hub_delete_client_note: { Args: { p_note_id: string }; Returns: Json }
      hub_finance_summary: { Args: never; Returns: Json }
      hub_overview: { Args: never; Returns: Json }
      hub_owned_business_id: { Args: never; Returns: string }
      hub_require_business: { Args: never; Returns: string }
      hub_set_client_stage: {
        Args: { p_client_id: string; p_stage: string }
        Returns: Json
      }
      increment_turismo_reactions: {
        Args: { post_id: string }
        Returns: undefined
      }
      increment_turismo_views: { Args: { post_id: string }; Returns: undefined }
      is_active_specialist: { Args: never; Returns: boolean }
      is_active_worker: { Args: never; Returns: boolean }
      is_admin: { Args: never; Returns: boolean }
      is_platform_leader: { Args: never; Returns: boolean }
      list_accompanying: {
        Args: { p_limit?: number; p_offset?: number; p_user_id: string }
        Returns: Json
      }
      list_companions: {
        Args: { p_limit?: number; p_offset?: number; p_user_id: string }
        Returns: Json
      }
      list_saved_collections: {
        Args: never
        Returns: {
          cover_saved_item_id: string
          created_at: string
          id: string
          item_count: number
          kind: string
          name: string
          preview_saved_item_ids: string[]
          updated_at: string
        }[]
      }
      log_ai_instruction_usage: {
        Args: { p_feature: string; p_instruction_ids: string[] }
        Returns: number
      }
      mark_event_no_shows: { Args: never; Returns: undefined }
      mark_no_show: { Args: { p_registration_id: string }; Returns: Json }
      messages_inbox: {
        Args: never
        Returns: {
          business_id: string | null
          last_message: string | null
          last_message_at: string | null
          other_id: string | null
          unread_count: number
        }[]
      }
      moderate_accommodation: {
        Args: { p_accommodation_id: string; p_note?: string; p_status: string }
        Returns: Json
      }
      moderate_business: {
        Args: { p_business_id: string; p_note?: string; p_status: string }
        Returns: Json
      }
      moderate_menu: {
        Args: { p_menu_id: string; p_note?: string; p_status: string }
        Returns: Json
      }
      moderate_post: {
        Args: { p_note?: string; p_post_id: string; p_status: string }
        Returns: Json
      }
      moderate_service:
        | {
            Args: { p_note?: string; p_service_id: string; p_status: string }
            Returns: Json
          }
        | {
            Args: {
              p_note: string
              p_seen_updated_at: string
              p_service_id: string
              p_status: string
            }
            Returns: Json
          }
      my_blocked_users: { Args: never; Returns: Json }
      my_event_qr: { Args: { p_event_id: string }; Returns: Json }
      notify_new_follow: {
        Args: { p_follower_id: string; p_target_id: string }
        Returns: undefined
      }
      panfilo_adjustment_ask: {
        Args: {
          p_other_times?: boolean | null
          p_quote_id: string
          p_target_minutes?: number | null
          p_target_price?: number | null
        }
        Returns: Json
      }
      panfilo_adjustment_keep: { Args: { p_recipient_id: string }; Returns: Json }
      panfilo_case_candidates: {
        Args: { p_business_ids: string[]; p_case_type: string }
        Returns: Json
      }
      panfilo_inbox: {
        Args: { p_cursor?: string | null; p_limit?: number; p_view: string }
        Returns: Json
      }
      panfilo_mode_set: { Args: { p_payload: Json }; Returns: Json }
      panfilo_mode_state: { Args: never; Returns: Json }
      panfilo_quote_accept: {
        Args: { p_customer_time_zone?: string | null; p_quote_id: string; p_starts_at: string }
        Returns: Json
      }
      panfilo_quote_send: { Args: { p_recipient_id: string; p_terms: Json }; Returns: Json }
      panfilo_quote_terms: { Args: { p_quote_id: string; p_starts_at: string }; Returns: Json }
      panfilo_recipient_decline: {
        Args: { p_block?: boolean; p_reason: string; p_recipient_id: string }
        Returns: Json
      }
      panfilo_recipients_decline_open: { Args: never; Returns: number }
      panfilo_request_create: { Args: { p_payload: Json }; Returns: Json }
      panfilo_request_open: { Args: { p_recipient_id: string }; Returns: Json }
      panfilo_request_report: {
        Args: { p_reason: string; p_recipient_id: string }
        Returns: undefined
      }
      panfilo_request_withdraw: { Args: { p_request_id: string }; Returns: Json }
      panfilo_requests_erase_mine: { Args: never; Returns: Json }
      panfilo_requests_export_mine: { Args: never; Returns: Json }
      panfilo_requests_mine: {
        Args: { p_limit?: number; p_request_id?: string | null }
        Returns: Json
      }
      panfilo_slots: {
        Args: { p_from: string; p_minutes: number; p_to: string }
        Returns: Json
      }
      paths_admin_classify_pending_shorts: {
        Args: { p_limit?: number }
        Returns: Json
      }
      paths_admin_content_coverage: { Args: never; Returns: Json }
      paths_admin_distance_to_high: { Args: never; Returns: Json }
      paths_admin_funnel: { Args: { p_days?: number }; Returns: Json }
      paths_admin_guard: { Args: never; Returns: undefined }
      paths_admin_intent_breakdown: { Args: { p_days?: number }; Returns: Json }
      paths_admin_overview: { Args: { p_days?: number }; Returns: Json }
      paths_admin_path_performance: {
        Args: { p_days?: number; p_limit?: number; p_offset?: number }
        Returns: Json
      }
      paths_admin_pending_enrichment: {
        Args: { p_limit?: number }
        Returns: Json
      }
      paths_admin_since: { Args: { p_days: number }; Returns: string }
      paths_admin_store_enrichment: { Args: { p_items: Json }; Returns: Json }
      paths_admin_update_settings: { Args: { p_patch: Json }; Returns: Json }
      paths_classify_pending: { Args: { p_limit?: number }; Returns: number }
      paths_classify_post: {
        Args: { p_force?: boolean; p_post_id: string }
        Returns: undefined
      }
      paths_classify_short: {
        Args: { p_force?: boolean; p_short_id: string }
        Returns: undefined
      }
      paths_contextual_for_post: { Args: { p_post_id: string }; Returns: Json }
      paths_contextual_for_short: {
        Args: { p_short_id: string }
        Returns: Json
      }
      paths_detail: {
        Args: { p_per_stage?: number; p_slug: string }
        Returns: Json
      }
      paths_get_config: { Args: never; Returns: Json }
      paths_is_enabled_for: { Args: { p_user_id: string }; Returns: boolean }
      paths_knob: {
        Args: {
          p_config: Json
          p_default: number
          p_key: string
          p_max: number
          p_min: number
        }
        Returns: number
      }
      paths_my_state: { Args: never; Returns: Json }
      paths_normalize_text: { Args: { p_text: string }; Returns: string }
      paths_recompute_intent: {
        Args: { p_user_id: string }
        Returns: undefined
      }
      paths_record_signals: {
        Args: { p_events: Json; p_surface?: string }
        Returns: Json
      }
      paths_regex_quote: { Args: { p_text: string }; Returns: string }
      paths_related_videos: {
        Args: { p_limit?: number; p_post_id: string }
        Returns: Json
      }
      paths_set_state: {
        Args: { p_path_id: string; p_status: string }
        Returns: Json
      }
      payment_admin_begin_refund: {
        Args: {
          p_amount_minor?: number
          p_checkout_id: string
          p_code?: string
          p_credits_action?: string
          p_reason?: string
        }
        Returns: Json
      }
      payment_admin_get: { Args: { p_admin_only?: boolean; p_checkout_id: string }; Returns: Json }
      payment_admin_list: {
        Args: {
          p_before?: string
          p_flag?: string
          p_limit?: number
          p_status?: string
        }
        Returns: Json
      }
      payment_admin_list_events: {
        Args: { p_limit?: number; p_status?: string }
        Returns: Json
      }
      payment_admin_resolve: {
        Args: { p_checkout_id: string; p_note: string }
        Returns: Json
      }
      payment_admin_resolve_refund: {
        Args: {
          p_amount_minor?: number
          p_code?: string
          p_note?: string
          p_outcome: string
          p_refund_id: string
        }
        Returns: Json
      }
      payment_admin_set_card: {
        Args: {
          p_code?: string
          p_min_account_age_hours?: number
          p_mode: string
          p_purposes?: string[]
        }
        Returns: Json
      }
      payment_admin_set_card_items: {
        Args: {
          p_code?: string
          p_enabled: boolean
          p_item_ids: string[]
          p_purpose: string
        }
        Returns: Json
      }
      payment_admin_state: { Args: never; Returns: Json }
      payment_apply_session: {
        Args: {
          p_amount_total: number
          p_currency: string
          p_livemode: boolean
          p_metadata_ok?: boolean
          p_payment_status: string
          p_period_end?: string
          p_period_start?: string
          p_provider_customer_id?: string
          p_provider_payment_intent?: string
          p_provider_session_id: string
          p_provider_subscription_id?: string
          p_session_status: string
        }
        Returns: Json
      }
      payment_apply_subscription: {
        Args: {
          p_amount_minor: number
          p_cancel_at_period_end: boolean
          p_currency: string
          p_livemode: boolean
          p_period_end: string
          p_period_start: string
          p_provider_subscription_id: string
          p_quantity: number
          p_status: string
        }
        Returns: Json
      }
      payment_assert_no_card_subscription: {
        Args: { p_member?: boolean; p_user_id: string }
        Returns: undefined
      }
      payment_attach_session: {
        Args: {
          p_checkout_id: string
          p_checkout_url: string
          p_session_id: string
        }
        Returns: Json
      }
      payment_begin_checkout: {
        Args: {
          p_ad_account_id?: string
          p_amount_minor?: number
          p_item_id?: string
          p_livemode?: boolean
          p_purpose: string
        }
        Returns: Json
      }
      payment_card_catalog: {
        Args: { p_ad_account_id?: string; p_purpose: string }
        Returns: Json
      }
      payment_card_gate: {
        Args: { p_ad_account_id: string; p_item_id: string; p_purpose: string }
        Returns: {
          amount_minor: number
          currency: string
          name_key: string
          open: boolean
          reason: string
          snapshot: Json
        }[]
      }
      payment_enqueue_provider_cancel: {
        Args: {
          p_at_period_end: boolean
          p_provider_subscription_id: string
          p_reason: string
        }
        Returns: undefined
      }
      payment_event_claim: {
        Args: {
          p_body_sha256: string
          p_event_id: string
          p_livemode: boolean
          p_outcome?: Json
          p_provider_created: number
          p_shape: Json
          p_status?: string
          p_subject: Json
          p_type: string
        }
        Returns: Json
      }
      payment_event_due: { Args: { p_limit: number }; Returns: Json }
      payment_event_finish: {
        Args: {
          p_event_id: string
          p_outcome?: Json
          p_retry_after_seconds?: number
          p_status: string
        }
        Returns: Json
      }
      payment_event_take: {
        Args: { p_event_id: string; p_lease_seconds: number }
        Returns: boolean
      }
      payment_fail_checkout: {
        Args: { p_checkout_id: string; p_code: string }
        Returns: Json
      }
      payment_finish_refund: {
        Args: {
          p_outcome: string
          p_provider_ref?: string
          p_refund_id: string
        }
        Returns: Json
      }
      payment_flag_reversal: {
        Args: { p_checkout_id: string; p_kind: string; p_provider_ref: string }
        Returns: Json
      }
      payment_grant_included_credits: {
        Args: {
          p_plan: Database["public"]["Tables"]["ai_plans"]["Row"]
          p_reason: string
          p_user_id: string
        }
        Returns: number
      }
      payment_is_currency_list: { Args: { p_list: string[] }; Returns: boolean }
      payment_minor_units: { Args: { p_currency: string }; Returns: number }
      payment_my_card_subscription: { Args: never; Returns: Json }
      payment_my_checkout: { Args: { p_checkout_id: string }; Returns: Json }
      payment_notify_admins: {
        Args: { p_body: string; p_kind: string; p_ref: string; p_title: string }
        Returns: undefined
      }
      payment_provider_subscription_for_user: {
        Args: { p_user_id: string }
        Returns: Json
      }
      payment_purge_events: { Args: { p_keep?: unknown }; Returns: number }
      payment_reconcile_subscriptions: {
        Args: { p_items: Json }
        Returns: Json
      }
      payment_record_provider_failure: {
        Args: { p_code: string; p_retry_seconds?: number }
        Returns: Json
      }
      payment_record_provider_health: {
        Args: {
          p_code?: string
          p_livemode?: boolean
          p_missing_events?: string[]
          p_previous_secret?: boolean
          p_status: string
          p_webhook_active?: boolean
          p_webhook_failures?: number
        }
        Returns: Json
      }
      payment_resolve_subject: {
        Args: {
          p_order_id?: string
          p_payment_intent?: string
          p_session_id?: string
          p_subscription_id?: string
        }
        Returns: Json
      }
      payment_subscription_candidates: {
        Args: { p_limit: number }
        Returns: Json
      }
      payment_sweep_candidates: { Args: { p_limit: number }; Returns: Json }
      payment_task_due: { Args: { p_limit: number }; Returns: Json }
      payment_task_finish: {
        Args: { p_code?: string; p_ok: boolean; p_task_id: string }
        Returns: Json
      }
      payment_touch_check: {
        Args: {
          p_checkout_id: string
          p_evidence?: boolean
          p_min_interval_seconds: number
        }
        Returns: Json
      }
      platform_check_security_code: {
        Args: { p_code: string; p_key: string }
        Returns: string
      }
      platform_text_limit_for_column: {
        Args: { column_name: string }
        Returns: number
      }
      market_browse: {
        Args: {
          p_condition?: string | null
          p_kind?: string | null
          p_limit?: number
          p_offset?: number
          p_sort?: string
          p_subcategory?: string | null
        }
        Returns: Json
      }
      market_get_item: { Args: { p_item_id: string }; Returns: Json }
      market_items_by_ids: { Args: { p_ids: string[] }; Returns: Json }
      market_my_purchases: { Args: never; Returns: Json }
      process_market_purchase: {
        Args: {
          contact_phone_param?: string
          delivery_param?: string
          item_id_param: string
          quantity_param?: number
          shipping_address_param?: string
        }
        Returns: Json
      }
      public_accommodation: { Args: { p_id: string }; Returns: Json }
      public_blog_post: { Args: { p_slug: string }; Returns: Json }
      public_business_profile: { Args: { p_id: string }; Returns: Json }
      public_event: { Args: { p_id: string }; Returns: Json }
      public_feed_ads: {
        Args: never
        Returns: {
          code_ref: string
          content: string
          created_at: string
          cta_label: string
          id: string
          image_url: string
          link_url: string
          target_continent: string
          target_countries: string[]
          target_country: string
          title: string
          type: string
        }[]
      }
      public_job: { Args: { p_id: string }; Returns: Json }
      public_reference_geo: { Args: never; Returns: Json }
      public_sitemap_data: { Args: never; Returns: Json }
      queue_event_notification: {
        Args: {
          p_dedupe_key: string
          p_kind: string
          p_registration_id: string
          p_scheduled_for: string
        }
        Returns: undefined
      }
      queue_event_participation_emails: {
        Args: { p_registration_id: string }
        Returns: undefined
      }
      queue_event_rejection_notification: {
        Args: { p_registration_id: string }
        Returns: undefined
      }
      save_market_item: {
        Args: { p_cart_name: string; p_item_id: string }
        Returns: Json
      }
      rec_accompany_status: { Args: { p_user_id: string }; Returns: Json }
      rec_accompany_status_batch: {
        Args: { p_user_ids: string[] }
        Returns: Json
      }
      rec_admin_metrics: {
        Args: { p_days?: number; p_variant?: string }
        Returns: Json
      }
      rec_admin_reclassify: {
        Args: { p_kind: string; p_limit?: number }
        Returns: number
      }
      rec_blocked: {
        Args: {
          p_author: string
          p_country: string
          p_entity_id: string
          p_profile: Json
          p_topics: string[]
          p_user_id: string
        }
        Returns: boolean
      }
      rec_blocked_among: { Args: { p_ids: string[] }; Returns: string[] }
      rec_bridge_short_engagement: {
        Args: {
          p_completions: number
          p_follows: number
          p_negatives: number
          p_percent_gain: number
          p_profile_visits: number
          p_replays: number
          p_shares: number
          p_short_id: string
          p_user_id: string
        }
        Returns: undefined
      }
      rec_classify_entity: {
        Args: { p_force?: boolean; p_id: string; p_kind: string }
        Returns: undefined
      }
      rec_classify_pending: {
        Args: { p_kind: string; p_limit?: number }
        Returns: number
      }
      rec_credit_affinity: {
        Args: {
          p_dimension: string
          p_gain: number
          p_new_entity: boolean
          p_user_id: string
          p_value: string
        }
        Returns: undefined
      }
      rec_credit_intent: {
        Args: {
          p_country: string
          p_gain: number
          p_intents: string[]
          p_new_entity: boolean
          p_user_id: string
        }
        Returns: undefined
      }
      rec_decay_affinity: { Args: { p_user_id: string }; Returns: undefined }
      rec_dim_match: {
        Args: { p_dimension: string; p_profile: Json; p_value: string }
        Returns: number
      }
      rec_effective_preferences: {
        Args: { p_user_id: string }
        Returns: {
          destination_cities: string[]
          destination_country_ids: string[]
          goals: string[]
          languages: string[]
          onboarded_at: string | null
          personalized_recommendations: boolean
          topics: string[]
          updated_at: string
          use_activity: boolean
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "user_content_preferences"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      rec_excluded_user_ids: { Args: { p_user_id: string }; Returns: string[] }
      rec_experiment_variant: {
        Args: { p_experiment?: string; p_user_id: string }
        Returns: string
      }
      rec_feed_open_session: {
        Args: { p_limit?: number; p_pool?: number }
        Returns: Json
      }
      rec_feed_posts: {
        Args: { p_limit?: number; p_offset?: number }
        Returns: Json
      }
      rec_feed_session_page: {
        Args: { p_limit?: number; p_offset?: number; p_session: string }
        Returns: Json
      }
      rec_freshness: {
        Args: { p_at: string; p_half_life_hours: number }
        Returns: number
      }
      rec_get_config: { Args: never; Returns: Json }
      rec_home_feed_sessions_enabled_for: {
        Args: { p_user_id: string }
        Returns: boolean
      }
      rec_is_enabled_for: { Args: { p_user_id: string }; Returns: boolean }
      rec_is_fatigued: {
        Args: {
          p_cooldown_hours: number
          p_entity_id: string
          p_kind: string
          p_max_impressions: number
          p_user_id: string
        }
        Returns: boolean
      }
      rec_is_suppressed: {
        Args: { p_key: string; p_scope: string; p_user_id: string }
        Returns: boolean
      }
      rec_match_keywords: { Args: { p_text: string }; Returns: Json }
      rec_my_preferences: { Args: never; Returns: Json }
      rec_my_profile: { Args: never; Returns: Json }
      rec_not_interested: {
        Args: {
          p_entity_kind?: string
          p_key: string
          p_reason?: string
          p_scope: string
        }
        Returns: Json
      }
      rec_peer_user_ids: { Args: { p_user_id: string }; Returns: string[] }
      rec_prune_retention: { Args: { p_limit?: number }; Returns: number }
      rec_rate_limit: {
        Args: { p_action: string; p_max: number; p_window_seconds: number }
        Returns: boolean
      }
      rec_reason: {
        Args: {
          p_author: string
          p_business: string
          p_country: string
          p_is_exploration: boolean
          p_is_social: boolean
          p_kind: string
          p_profile: Json
          p_topics: string[]
        }
        Returns: string
      }
      rec_recommend: {
        Args: { p_limit?: number; p_offset?: number; p_surface: string }
        Returns: Json
      }
      rec_record_events: {
        Args: { p_events: Json; p_surface?: string }
        Returns: Json
      }
      rec_relationship_status: { Args: { p_user_id: string }; Returns: Json }
      rec_resolve_country: { Args: { p_name: string }; Returns: string }
      rec_rollup_metrics: { Args: { p_limit?: number }; Returns: number }
      rec_set_preferences: { Args: { p_patch: Json }; Returns: Json }
      rec_surface_accommodation: {
        Args: { p_limit?: number; p_offset?: number }
        Returns: Json
      }
      rec_surface_blog: {
        Args: { p_limit?: number; p_offset?: number }
        Returns: Json
      }
      rec_surface_communities: {
        Args: { p_limit?: number; p_offset?: number }
        Returns: Json
      }
      rec_surface_events: {
        Args: { p_limit?: number; p_offset?: number }
        Returns: Json
      }
      rec_surface_help_requests: {
        Args: { p_limit?: number; p_offset?: number }
        Returns: Json
      }
      rec_surface_jobs: {
        Args: { p_limit?: number; p_offset?: number }
        Returns: Json
      }
      rec_surface_people: {
        Args: { p_limit?: number; p_offset?: number }
        Returns: Json
      }
      rec_surface_services: {
        Args: { p_limit?: number; p_offset?: number }
        Returns: Json
      }
      rec_surface_specialists: {
        Args: { p_limit?: number; p_offset?: number }
        Returns: Json
      }
      rec_surface_stories: { Args: { p_limit?: number }; Returns: Json }
      rec_topic_match: {
        Args: { p_profile: Json; p_topics: string[] }
        Returns: number
      }
      rec_undo_not_interested: {
        Args: { p_key: string; p_scope: string }
        Returns: Json
      }
      rec_viewer_profile: { Args: { p_user_id: string }; Returns: Json }
      redeem_mfa_reset: { Args: { p_token: string }; Returns: Json }
      refund_ai_credits: {
        Args: { p_reason?: string; p_transaction_id: string }
        Returns: Json
      }
      refund_ai_usage: {
        Args: { p_reason?: string; p_usage_event_id: string }
        Returns: Json
      }
      register_for_event: {
        Args: { p_contribution?: number; p_event_id: string }
        Returns: Json
      }
      remove_coordinator: { Args: { p_user_id: string }; Returns: Json }
      remove_national_leader: { Args: { p_country_id: string }; Returns: Json }
      render_notification_email: {
        Args: { p_kind: string; p_lang: string; p_params: Json }
        Returns: {
          body: string
          cta_text: string
          subject: string
        }[]
      }
      replace_national_leader: {
        Args: { p_country_id: string; p_new_user_id: string }
        Returns: Json
      }
      request_client_meta: { Args: never; Returns: Json }
      request_mfa_reset: { Args: never; Returns: Json }
      review_advertisement: {
        Args: { p_ad_id: string; p_approve: boolean; p_note?: string }
        Returns: {
          business_page_id: string | null
          code_ref: string | null
          content: string | null
          created_at: string | null
          cta_label: string | null
          display_seconds: number | null
          duration_days: number | null
          expires_at: string | null
          id: string
          image_url: string | null
          link_url: string | null
          placement: string | null
          plan_id: string | null
          review_note: string | null
          reviewed_at: string | null
          status: string | null
          submitted_by: string | null
          target_continent: string | null
          target_country: string | null
          target_group_id: string | null
          title: string | null
          type: string | null
        }
        SetofOptions: {
          from: "*"
          to: "advertisements"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      review_delete: { Args: { p_business_id: string }; Returns: Json }
      review_json: { Args: { p_review_id: string }; Returns: Json }
      review_submit: {
        Args: { p_business_id: string; p_comment: string; p_rating: number }
        Returns: Json
      }
      save_post_slides: {
        Args: { p_post_id: string; p_slides: Json }
        Returns: number
      }
      search_candidates_v1: {
        Args: {
          p_category?: string
          p_city?: string
          p_country?: string
          p_limit?: number
          p_offset?: number
          p_query: string
          p_type_weights?: Json
          p_types?: string[]
        }
        Returns: Json
      }
      search_doc_clip: {
        Args: { p_max: number; p_text: string }
        Returns: string
      }
      search_doc_norm: { Args: { p_parts: string[] }; Returns: string }
      search_doc_remove: {
        Args: { p_entity_id: string; p_entity_type: string }
        Returns: undefined
      }
      search_doc_upsert: {
        Args: {
          p_category: string
          p_city: string
          p_country: string
          p_created_at: string
          p_entity_id: string
          p_entity_type: string
          p_extra: string
          p_language: string
          p_link_path: string
          p_owner_id: string
          p_summary: string
          p_thumbnail: string
          p_title: string
          p_updated_at: string
          p_visibility: string
        }
        Returns: undefined
      }
      search_excluded_user_ids: { Args: never; Returns: string[] }
      search_help_requests_suppressed: {
        Args: { p_ids: string[] }
        Returns: string[]
      }
      search_hydrate_v1: { Args: { p_candidates: Json }; Returns: Json }
      search_index_ack: { Args: { p_done: Json }; Returns: number }
      search_index_pending: { Args: { p_limit?: number }; Returns: Json }
      search_profiles: {
        Args: { p_limit?: number; p_query: string }
        Returns: Json
      }
      search_profiles_suppressed: {
        Args: { p_ids: string[] }
        Returns: string[]
      }
      search_project_entity: {
        Args: { p_entity_id: string; p_entity_type: string }
        Returns: undefined
      }
      search_project_help_request: {
        Args: { p_entity_id: string }
        Returns: undefined
      }
      search_query_v1: {
        Args: {
          p_category?: string
          p_city?: string
          p_country?: string
          p_limit?: number
          p_offset?: number
          p_query: string
          p_type_weights?: Json
          p_types?: string[]
        }
        Returns: Json
      }
      search_suggest_v1: {
        Args: { p_limit?: number; p_prefix: string; p_types?: string[] }
        Returns: Json
      }
      service_list_mine: { Args: never; Returns: Json }
      service_remove: { Args: { p_service_id: string }; Returns: Json }
      service_save: { Args: { p_payload: Json; p_service_id?: string | null }; Returns: Json }
      session_bootstrap: { Args: never; Returns: Json }
      session_pulse: { Args: never; Returns: Json }
      shorts_abort_upload: {
        Args: { p_reason?: string; p_upload_id: string }
        Returns: Json
      }
      shorts_admin_list: {
        Args: {
          p_business_page_id?: string
          p_limit?: number
          p_moderation_status?: string
          p_offset?: number
          p_search?: string
          p_status?: string
        }
        Returns: Json
      }
      shorts_admin_moderate: {
        Args: { p_decision: string; p_reason?: string; p_short_id: string }
        Returns: Json
      }
      shorts_admin_overview: { Args: never; Returns: Json }
      shorts_admin_retry_processing: {
        Args: { p_short_id: string }
        Returns: Json
      }
      shorts_admin_set_page_suspension: {
        Args: {
          p_business_page_id: string
          p_daily_upload_limit?: number
          p_monthly_upload_limit?: number
          p_reason?: string
          p_suspended: boolean
        }
        Returns: Json
      }
      shorts_admin_update_settings: { Args: { p_patch: Json }; Returns: Json }
      shorts_assert_can_publish: {
        Args: { p_business_page_id: string }
        Returns: {
          auto_publish_after_moderation: boolean
          caption_max_chars: number
          concurrent_upload_limit: number
          daily_upload_limit: number
          id: boolean
          max_duration_seconds: number
          max_frame_rate: number
          max_height: number
          max_source_bytes: number
          max_width: number
          monthly_source_bytes_limit: number
          monthly_upload_limit: number
          processing_enabled: boolean
          publishing_enabled: boolean
          ranking: Json
          shorts_enabled: boolean
          sponsored_enabled: boolean
          total_storage_bytes_limit: number
          updated_at: string
          updated_by: string | null
          upload_ttl_seconds: number
        }
        SetofOptions: {
          from: "*"
          to: "shorts_settings"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      shorts_attach_media: {
        Args: {
          p_master_manifest_path?: string
          p_poster_path?: string
          p_processed_size_bytes?: number
          p_short_id: string
          p_thumbnail_path?: string
          p_video_path: string
        }
        Returns: Json
      }
      shorts_audit: {
        Args: {
          p_action: string
          p_business_page_id: string
          p_metadata?: Json
          p_next: string
          p_previous: string
          p_short_id: string
        }
        Returns: undefined
      }
      shorts_begin_upload: {
        Args: {
          p_business_page_id: string
          p_declared_size_bytes: number
          p_idempotency_key?: string
          p_part_size_bytes?: number
        }
        Returns: Json
      }
      shorts_browse_feed: {
        Args: { p_before?: string; p_limit?: number }
        Returns: {
          aspect_ratio: number
          author_user_id: string
          business_page_id: string
          caption: string
          category: string
          comments_count: number
          duration_seconds: number
          height: number
          id: string
          is_sponsored: boolean
          language: string
          likes_count: number
          master_manifest_path: string
          page_category: string
          page_logo_url: string
          page_name: string
          page_public_id: string
          playback_type: string
          poster_path: string
          published_at: string
          reposts_count: number
          saves_count: number
          score: number
          shares_count: number
          thumbnail_path: string
          video_path: string
          viewer_following: boolean
          viewer_liked: boolean
          viewer_reposted: boolean
          viewer_saved: boolean
          views_count: number
          width: number
        }[]
      }
      shorts_can_manage_page: {
        Args: { p_business_page_id: string }
        Returns: boolean
      }
      shorts_can_moderate: { Args: never; Returns: boolean }
      shorts_check_rate_limit: {
        Args: { p_bucket: string; p_max: number; p_window_seconds: number }
        Returns: boolean
      }
      shorts_cleanup_expired: { Args: { p_limit?: number }; Returns: Json }
      shorts_complete_upload: {
        Args: {
          p_media: Json
          p_source_size_bytes: number
          p_upload_id: string
        }
        Returns: Json
      }
      shorts_creator_analytics: {
        Args: { p_business_page_id: string; p_days?: number }
        Returns: Json
      }
      shorts_delete: { Args: { p_short_id: string }; Returns: Json }
      shorts_following_feed: {
        Args: { p_before?: string; p_limit?: number }
        Returns: {
          aspect_ratio: number
          author_user_id: string
          business_page_id: string
          caption: string
          category: string
          comments_count: number
          duration_seconds: number
          height: number
          id: string
          is_sponsored: boolean
          language: string
          likes_count: number
          master_manifest_path: string
          page_category: string
          page_logo_url: string
          page_name: string
          page_public_id: string
          playback_type: string
          poster_path: string
          published_at: string
          reposts_count: number
          saves_count: number
          score: number
          shares_count: number
          thumbnail_path: string
          video_path: string
          viewer_following: boolean
          viewer_liked: boolean
          viewer_reposted: boolean
          viewer_saved: boolean
          views_count: number
          width: number
        }[]
      }
      shorts_for_you_feed: {
        Args: { p_exclude?: string[]; p_limit?: number }
        Returns: {
          aspect_ratio: number
          author_user_id: string
          business_page_id: string
          caption: string
          category: string
          comments_count: number
          duration_seconds: number
          height: number
          id: string
          is_sponsored: boolean
          language: string
          likes_count: number
          master_manifest_path: string
          page_category: string
          page_logo_url: string
          page_name: string
          page_public_id: string
          playback_type: string
          poster_path: string
          published_at: string
          reposts_count: number
          saves_count: number
          score: number
          shares_count: number
          thumbnail_path: string
          video_path: string
          viewer_following: boolean
          viewer_liked: boolean
          viewer_reposted: boolean
          viewer_saved: boolean
          views_count: number
          width: number
        }[]
      }
      shorts_get_config: { Args: never; Returns: Json }
      shorts_get_one: {
        Args: { p_short_id: string }
        Returns: {
          aspect_ratio: number
          author_user_id: string
          business_page_id: string
          caption: string
          category: string
          comments_count: number
          duration_seconds: number
          height: number
          id: string
          is_sponsored: boolean
          language: string
          likes_count: number
          master_manifest_path: string
          page_category: string
          page_logo_url: string
          page_name: string
          page_public_id: string
          playback_type: string
          poster_path: string
          published_at: string
          reposts_count: number
          saves_count: number
          score: number
          shares_count: number
          thumbnail_path: string
          video_path: string
          viewer_following: boolean
          viewer_liked: boolean
          viewer_reposted: boolean
          viewer_saved: boolean
          views_count: number
          width: number
        }[]
      }
      shorts_is_visible: {
        Args: { p_short: Database["public"]["Tables"]["shorts"]["Row"] }
        Returns: boolean
      }
      shorts_my_page_shorts: {
        Args: { p_business_page_id: string; p_limit?: number }
        Returns: Json
      }
      shorts_notify_author: {
        Args: {
          p_body: string
          p_short_id: string
          p_title: string
          p_type: string
        }
        Returns: undefined
      }
      shorts_page_feed: {
        Args: {
          p_before?: string
          p_business_page_id: string
          p_limit?: number
        }
        Returns: {
          aspect_ratio: number
          author_user_id: string
          business_page_id: string
          caption: string
          category: string
          comments_count: number
          duration_seconds: number
          height: number
          id: string
          is_sponsored: boolean
          language: string
          likes_count: number
          master_manifest_path: string
          page_category: string
          page_logo_url: string
          page_name: string
          page_public_id: string
          playback_type: string
          poster_path: string
          published_at: string
          reposts_count: number
          saves_count: number
          score: number
          shares_count: number
          thumbnail_path: string
          video_path: string
          viewer_following: boolean
          viewer_liked: boolean
          viewer_reposted: boolean
          viewer_saved: boolean
          views_count: number
          width: number
        }[]
      }
      shorts_publish: {
        Args: {
          p_caption?: string
          p_category?: string
          p_country_id?: string
          p_hashtags?: string[]
          p_language?: string
          p_route_phrase?: string
          p_short_id: string
          p_visibility?: string
        }
        Returns: Json
      }
      shorts_recompute_score: {
        Args: { p_short_id: string }
        Returns: undefined
      }
      shorts_record_engagement: {
        Args: { p_events: Json; p_short_id: string; p_surface?: string }
        Returns: Json
      }
      shorts_record_upload_progress: {
        Args: {
          p_etag?: string
          p_multipart_id?: string
          p_part_number?: number
          p_upload_id: string
        }
        Returns: Json
      }
      shorts_report: {
        Args: { p_reason: string; p_short_id: string }
        Returns: Json
      }
      shorts_set_not_interested: {
        Args: { p_short_id: string; p_value?: boolean }
        Returns: Json
      }
      shorts_set_poster: {
        Args: {
          p_poster_path: string
          p_short_id: string
          p_thumbnail_path?: string
        }
        Returns: Json
      }
      shorts_viral_feed: {
        Args: { p_exclude?: string[]; p_limit?: number }
        Returns: {
          aspect_ratio: number
          author_user_id: string
          business_page_id: string
          caption: string
          category: string
          comments_count: number
          duration_seconds: number
          height: number
          id: string
          is_sponsored: boolean
          language: string
          likes_count: number
          master_manifest_path: string
          page_category: string
          page_logo_url: string
          page_name: string
          page_public_id: string
          playback_type: string
          poster_path: string
          published_at: string
          reposts_count: number
          saves_count: number
          score: number
          shares_count: number
          thumbnail_path: string
          video_path: string
          viewer_following: boolean
          viewer_liked: boolean
          viewer_reposted: boolean
          viewer_saved: boolean
          views_count: number
          width: number
        }[]
      }
      show_limit: { Args: never; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      specialist_admin_review_verification: {
        Args: { p_approve: boolean; p_note?: string; p_verification_id: string }
        Returns: Json
      }
      specialist_admin_revoke_verification: {
        Args: { p_reason: string; p_verification_id: string }
        Returns: Json
      }
      specialist_admin_set_verification_policy: {
        Args: { p_key: string; p_value: boolean }
        Returns: Json
      }
      specialist_admin_verification_detail: {
        Args: { p_verification_id: string }
        Returns: Json
      }
      specialist_admin_verification_queue: { Args: never; Returns: Json }
      specialist_register: {
        Args: {
          p_address: string
          p_categories: string[]
          p_continent_id: string
          p_country_id: string
          p_email: string | null
          p_phone: string | null
        }
        Returns: Json
      }
      specialist_request_verification: {
        Args: {
          p_accuracy_m?: number
          p_business_id: string
          p_country_code: string
          p_latitude?: number
          p_legal_name: string
          p_located_at?: string
          p_longitude?: number
          p_registration_number?: string
          p_tax_id: string
          p_website_url?: string
        }
        Returns: Json
      }
      specialist_review_summaries: {
        Args: { p_business_ids: string[] }
        Returns: {
          business_id: string
          rating: number
          reviews: number
        }[]
      }
      specialist_reviews: {
        Args: {
          p_before_created_at?: string
          p_before_id?: string
          p_business_id: string
          p_limit?: number
        }
        Returns: Json
      }
      specialist_update: { Args: { p_patch: Json }; Returns: Json }
      specialist_verification_is_staff: { Args: never; Returns: boolean }
      specialist_verification_state: {
        Args: { p_business_id: string }
        Returns: Json
      }
      staff_resolve_report: {
        Args: { p_action: string; p_report_id: string }
        Returns: Json
      }
      staff_review_activation: {
        Args: { p_action: string; p_request_id: string }
        Returns: Json
      }
      staff_set_business_status: {
        Args: { p_action: string; p_business_id: string; p_months?: number; p_reason?: string }
        Returns: Json
      }
      story_video_abort_upload: {
        Args: { p_reason?: string; p_upload_id: string }
        Returns: Json
      }
      story_video_attach_media: {
        Args: {
          p_description?: string
          p_latitude?: number
          p_longitude?: number
          p_poster_path: string
          p_poster_url: string
          p_story_id: string
          p_video_path: string
        }
        Returns: Json
      }
      story_video_begin_upload: {
        Args: {
          p_declared_size_bytes: number
          p_idempotency_key?: string
          p_part_size_bytes: number
        }
        Returns: Json
      }
      story_video_complete_upload: {
        Args: {
          p_media: Json
          p_source_size_bytes: number
          p_upload_id: string
        }
        Returns: Json
      }
      story_video_record_upload_progress: {
        Args: {
          p_etag?: string
          p_multipart_id?: string
          p_part_number?: number
          p_upload_id: string
        }
        Returns: Json
      }
      support_contact_id: { Args: never; Returns: string }
      unblock_user: { Args: { p_user_id: string }; Returns: Json }
      unfollow_user: { Args: { p_user_id: string }; Returns: Json }
      update_coordinator_city: {
        Args: { p_new_city: string; p_user_id: string }
        Returns: Json
      }
      users_are_blocked: {
        Args: { p_a: string; p_b: string }
        Returns: boolean
      }
      vote_poll: {
        Args: { p_option_ids: string[]; p_poll_id: string }
        Returns: Json
      }
      wallet_overview: { Args: { p_limit?: number }; Returns: Json }
      worker_create: {
        Args: { p_permissions?: Json; p_user_id: string }
        Returns: Json
      }
      worker_has_permission: {
        Args: { p_permission: string }
        Returns: boolean
      }
      worker_is_active: { Args: never; Returns: boolean }
      worker_log_action: {
        Args: {
          p_action: string
          p_entity_id?: string
          p_entity_type?: string
          p_permission: string
        }
        Returns: undefined
      }
      worker_log_session: { Args: never; Returns: undefined }
      worker_manage_user: {
        Args: {
          p_action: string
          p_months?: number
          p_reason?: string
          p_user_id: string
        }
        Returns: Json
      }
      worker_roster: {
        Args: never
        Returns: {
          avatar_url: string
          created_at: string
          email: string
          full_name: string
          is_active: boolean
          last_login_at: string
          login_count: number
          permissions: Json
          worker_id: string
        }[]
      }
      worker_set_active: {
        Args: { p_active: boolean; p_worker_id: string }
        Returns: Json
      }
      worker_set_permissions: {
        Args: { p_permissions: Json; p_worker_id: string }
        Returns: Json
      }
      worker_stats: { Args: { p_worker_id: string }; Returns: Json }
      // HIMMIH Talent candidate API (supabase/migrations/20261004210000_himmih_business_talent.sql).
      talent_list_open_jobs: {
        Args: { p_country?: string | null; p_workplace?: string | null; p_query?: string | null; p_before?: string | null; p_limit?: number }
        Returns: Json
      }
      talent_get_public_job: { Args: { p_job_id: string }; Returns: Json }
      talent_apply: { Args: { p_job_id: string; p_cover_letter?: string | null; p_cv_key?: string | null }; Returns: Json }
      talent_my_applications: { Args: never; Returns: Json }
      talent_withdraw_application: { Args: { p_application_id: string }; Returns: Json }
      talent_profile_get_mine: { Args: never; Returns: Json }
      talent_profile_save: { Args: { p_expected_version: number | null; p_profile: Json; p_sections?: Json }; Returns: Json }
      talent_profile_delete: { Args: never; Returns: Json }
      talent_profile_get_public: { Args: { p_profile_id: string }; Returns: Json }
      talent_profile_public_cv: { Args: { p_user_id: string }; Returns: string | null }
      // 20261106170400: the member's open references, claiming the "Pagar" one when asked (after the evidence was recorded).
      transfer_open_payment_references: { Args: { p_claim_payment?: boolean }; Returns: Json }
    }
    Enums: {
      [_ in never]: never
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
    Enums: {},
  },
} as const
