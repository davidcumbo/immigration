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
    PostgrestVersion: "14.4"
  }
  public: {
    Tables: {
      accessibility_rollback_20261107200000: {
        Row: {
          definition: NonNullable<Json>
          object: string
          saved_at: string
        }
        ComputedFields: never
        Insert: {
          definition: NonNullable<Json>
          object: string
          saved_at?: string
        }
        Update: {
          definition?: NonNullable<Json>
          object?: string
          saved_at?: string
        }
        Relationships: []
      }
      accommodation_photos: {
        Row: {
          accommodation_id: string | null
          created_at: string | null
          id: string
          url: string
        }
        ComputedFields: never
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
        ComputedFields: never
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
      account_deletions: {
        Row: {
          references_cleared: number
          requested_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          references_cleared?: number
          requested_at?: string
          user_id: string
        }
        Update: {
          references_cleared?: number
          requested_at?: string
          user_id?: string
        }
        Relationships: []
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
        ComputedFields: never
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
          invitee_email: string | null
          invitee_user_id: string | null
          responded_at: string | null
          role: string
          status: string
        }
        ComputedFields: never
        Insert: {
          ad_account_id: string
          created_at?: string
          expires_at?: string
          id?: string
          invited_by: string
          invitee_email?: string | null
          invitee_user_id?: string | null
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
          invitee_email?: string | null
          invitee_user_id?: string | null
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
        ComputedFields: never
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
          organization_id: string | null
          sales_owner_id: string | null
          status: string
          tier: string
          updated_at: string
          verification_level: string
        }
        ComputedFields: never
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
          organization_id?: string | null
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
          organization_id?: string | null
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
          {
            foreignKeyName: "ad_accounts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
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
        ComputedFields: never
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
          metadata: NonNullable<Json>
          target_id: string | null
          target_type: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          actor_kind: string
          ad_account_id?: string | null
          created_at?: string
          id?: never
          metadata?: NonNullable<Json>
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
          metadata?: NonNullable<Json>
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
        ComputedFields: never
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
        ComputedFields: never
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
          policy_flags: NonNullable<Json>
          review_note: string | null
          source: string
          start_at: string | null
          status: string
          submitted_at: string | null
          suspended_from_status: string | null
          updated_at: string
          version: number
        }
        ComputedFields: never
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
          policy_flags?: NonNullable<Json>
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
          policy_flags?: NonNullable<Json>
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
        ComputedFields: never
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
      ad_conversion_tokens: {
        Row: {
          ad_account_id: string
          ad_unit_id: string
          campaign_id: string
          converted_at: string | null
          created_at: string
          placement: string
          token: string
          viewer_id: string | null
        }
        ComputedFields: never
        Insert: {
          ad_account_id: string
          ad_unit_id: string
          campaign_id: string
          converted_at?: string | null
          created_at?: string
          placement: string
          token: string
          viewer_id?: string | null
        }
        Update: {
          ad_account_id?: string
          ad_unit_id?: string
          campaign_id?: string
          converted_at?: string | null
          created_at?: string
          placement?: string
          token?: string
          viewer_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ad_conversion_tokens_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_conversion_tokens_ad_unit_id_fkey"
            columns: ["ad_unit_id"]
            isOneToOne: false
            referencedRelation: "ad_units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_conversion_tokens_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "ad_campaigns"
            referencedColumns: ["id"]
          },
        ]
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
          policy_flags: NonNullable<Json>
          primary_text: string | null
          review_note: string | null
          review_status: string
          updated_at: string
        }
        ComputedFields: never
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
          policy_flags?: NonNullable<Json>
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
          policy_flags?: NonNullable<Json>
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
        ComputedFields: never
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
          ad_set_id: string | null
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
          signals: Json | null
          user_id: string | null
          viewer_country: string | null
        }
        ComputedFields: never
        Insert: {
          ad_account_id: string
          ad_set_id?: string | null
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
          signals?: Json | null
          user_id?: string | null
          viewer_country?: string | null
        }
        Update: {
          ad_account_id?: string
          ad_set_id?: string | null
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
          signals?: Json | null
          user_id?: string | null
          viewer_country?: string | null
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
            foreignKeyName: "ad_delivery_events_ad_set_id_fkey"
            columns: ["ad_set_id"]
            isOneToOne: false
            referencedRelation: "ad_sets"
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
      ad_leads: {
        Row: {
          ad_account_id: string
          ad_unit_id: string
          campaign_id: string
          consent_at: string
          created_at: string
          email: string
          full_name: string
          id: string
          phone: string | null
          viewer_id: string
        }
        ComputedFields: never
        Insert: {
          ad_account_id: string
          ad_unit_id: string
          campaign_id: string
          consent_at?: string
          created_at?: string
          email: string
          full_name: string
          id?: string
          phone?: string | null
          viewer_id: string
        }
        Update: {
          ad_account_id?: string
          ad_unit_id?: string
          campaign_id?: string
          consent_at?: string
          created_at?: string
          email?: string
          full_name?: string
          id?: string
          phone?: string | null
          viewer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ad_leads_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_leads_ad_unit_id_fkey"
            columns: ["ad_unit_id"]
            isOneToOne: false
            referencedRelation: "ad_units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_leads_campaign_id_fkey"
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
          duration_ms: number | null
          height: number
          id: string
          media_key: string
          media_type: string
          poster_asset_id: string | null
          sha256: string
          uploaded_by: string
          width: number
        }
        ComputedFields: never
        Insert: {
          ad_account_id: string
          byte_size: number
          created_at?: string
          duration_ms?: number | null
          height: number
          id?: string
          media_key: string
          media_type: string
          poster_asset_id?: string | null
          sha256: string
          uploaded_by: string
          width: number
        }
        Update: {
          ad_account_id?: string
          byte_size?: number
          created_at?: string
          duration_ms?: number | null
          height?: number
          id?: string
          media_key?: string
          media_type?: string
          poster_asset_id?: string | null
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
          {
            foreignKeyName: "ad_media_assets_poster_asset_id_fkey"
            columns: ["poster_asset_id"]
            isOneToOne: false
            referencedRelation: "ad_media_assets"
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
          policy_flags: NonNullable<Json>
          requires_senior: boolean
          resolved_at: string | null
          resolved_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          ad_account_id: string
          campaign_id?: string | null
          created_at?: string
          decision?: string | null
          id?: string
          kind: string
          note?: string | null
          policy_flags?: NonNullable<Json>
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
          policy_flags?: NonNullable<Json>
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
        ComputedFields: never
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
        ComputedFields: never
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
          placement_mode: string
          placements: string[]
          targeting: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ad_account_id: string
          bid_cents?: number | null
          billing_event?: string
          campaign_id: string
          created_at?: string
          frequency_cap_per_day?: number
          id?: string
          name?: string
          placement_mode?: string
          placements?: string[]
          targeting?: NonNullable<Json>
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
          placement_mode?: string
          placements?: string[]
          targeting?: NonNullable<Json>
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
      ad_unit_reports: {
        Row: {
          ad_account_id: string
          ad_unit_id: string
          campaign_id: string
          created_at: string
          details: string | null
          id: string
          reason: string
          reporter_id: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          ad_account_id: string
          ad_unit_id: string
          campaign_id: string
          created_at?: string
          details?: string | null
          id?: string
          reason: string
          reporter_id?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Update: {
          ad_account_id?: string
          ad_unit_id?: string
          campaign_id?: string
          created_at?: string
          details?: string | null
          id?: string
          reason?: string
          reporter_id?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "ad_unit_reports_ad_account_id_fkey"
            columns: ["ad_account_id"]
            isOneToOne: false
            referencedRelation: "ad_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_unit_reports_ad_unit_id_fkey"
            columns: ["ad_unit_id"]
            isOneToOne: false
            referencedRelation: "ad_units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ad_unit_reports_campaign_id_fkey"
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
        ComputedFields: never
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
          sequence: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          image_url?: string | null
          is_read?: boolean | null
          message?: string | null
          receiver_id: string
          reply_to_id?: string | null
          sender_id?: string | null
          sequence?: number | null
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
          sequence?: number | null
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
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          description?: string | null
          is_public?: boolean
          key: string
          updated_at?: string
          updated_by?: string | null
          value: NonNullable<Json>
        }
        Update: {
          description?: string | null
          is_public?: boolean
          key?: string
          updated_at?: string
          updated_by?: string | null
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      ads_sso_grants: {
        Row: {
          aal: string | null
          challenge: string
          code_hash: string
          created_at: string
          expires_at: string
          used_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          aal?: string | null
          challenge: string
          code_hash: string
          created_at?: string
          expires_at?: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          aal?: string | null
          challenge?: string
          code_hash?: string
          created_at?: string
          expires_at?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      ai_billing_events: {
        Row: {
          event_id: string
          outcome: Json | null
          processed_at: string | null
          received_at: string
          type: string
        }
        ComputedFields: never
        Insert: {
          event_id: string
          outcome?: Json | null
          processed_at?: string | null
          received_at?: string
          type: string
        }
        Update: {
          event_id?: string
          outcome?: Json | null
          processed_at?: string | null
          received_at?: string
          type?: string
        }
        Relationships: []
      }
      ai_credit_costs: {
        Row: {
          credit_cost: number
          feature_key: string
          is_advanced: boolean
          updated_at: string
        }
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
          provider_session_id: string | null
          reversed_cents: number
          status: string
          stripe_session_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          checkout_id?: string | null
          created_at?: string
          credits_amount: number
          currency?: string
          id?: string
          package_id?: string | null
          provider_payment_intent?: string | null
          provider_session_id?: string | null
          reversed_cents?: number
          status?: string
          stripe_session_id?: string | null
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
          provider_session_id?: string | null
          reversed_cents?: number
          status?: string
          stripe_session_id?: string | null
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
        ComputedFields: never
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
        ComputedFields: never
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
          long_context_tokens: number | null
          long_input_usd_per_mtok: number | null
          long_output_usd_per_mtok: number | null
          model_id: string
          output_usd_per_mtok: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          input_usd_per_mtok: number
          is_active?: boolean
          label: string
          long_context_tokens?: number | null
          long_input_usd_per_mtok?: number | null
          long_output_usd_per_mtok?: number | null
          model_id: string
          output_usd_per_mtok: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          input_usd_per_mtok?: number
          is_active?: boolean
          label?: string
          long_context_tokens?: number | null
          long_input_usd_per_mtok?: number | null
          long_output_usd_per_mtok?: number | null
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
        ComputedFields: never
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
        ComputedFields: never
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
      ai_source_facts: {
        Row: {
          body: string
          fetched_at: string
          scope: string
          source_key: string
        }
        ComputedFields: never
        Insert: {
          body: string
          fetched_at?: string
          scope: string
          source_key: string
        }
        Update: {
          body?: string
          fetched_at?: string
          scope?: string
          source_key?: string
        }
        Relationships: []
      }
      ai_source_orders: {
        Row: {
          finished_at: string | null
          id: string
          note: string | null
          ordered_at: string
          ordered_by: string | null
          status: string
          step: number
        }
        ComputedFields: never
        Insert: {
          finished_at?: string | null
          id?: string
          note?: string | null
          ordered_at?: string
          ordered_by?: string | null
          status: string
          step?: number
        }
        Update: {
          finished_at?: string | null
          id?: string
          note?: string | null
          ordered_at?: string
          ordered_by?: string | null
          status?: string
          step?: number
        }
        Relationships: [
          {
            foreignKeyName: "ai_source_orders_ordered_by_fkey"
            columns: ["ordered_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_source_orders_ordered_by_fkey"
            columns: ["ordered_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_stripe_checkouts: {
        Row: {
          created_at: string
          plan_id: string
          session_id: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          plan_id: string
          session_id: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          plan_id?: string
          session_id?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_stripe_checkouts_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "ai_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_stripe_checkouts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_stripe_checkouts_user_id_fkey"
            columns: ["user_id"]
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
        ComputedFields: never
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
          last_invoice_id: string | null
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
        ComputedFields: never
        Insert: {
          activated_by?: string | null
          cancel_at_period_end?: boolean
          cancelled_at?: string | null
          cancelled_by?: string | null
          created_at?: string
          current_period_end: string
          current_period_start?: string
          id?: string
          last_invoice_id?: string | null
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
          last_invoice_id?: string | null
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
      availability_rules: {
        Row: {
          business_id: string
          end_minute: number
          id: string
          start_minute: number
          weekday: number
        }
        ComputedFields: never
        Insert: {
          business_id: string
          end_minute: number
          id?: string
          start_minute: number
          weekday: number
        }
        Update: {
          business_id?: string
          end_minute?: number
          id?: string
          start_minute?: number
          weekday?: number
        }
        Relationships: [
          {
            foreignKeyName: "availability_rules_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      availability_time_off: {
        Row: {
          business_id: string
          created_at: string
          ends_on: string
          id: string
          note: string | null
          starts_on: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          ends_on: string
          id?: string
          note?: string | null
          starts_on: string
        }
        Update: {
          business_id?: string
          created_at?: string
          ends_on?: string
          id?: string
          note?: string | null
          starts_on?: string
        }
        Relationships: [
          {
            foreignKeyName: "availability_time_off_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
      booking_notes: {
        Row: {
          booking_id: string
          created_at: string
          customer_note: string
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          created_at?: string
          customer_note: string
        }
        Update: {
          booking_id?: string
          created_at?: string
          customer_note?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_notes_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_settings: {
        Row: {
          buffer_minutes: number
          business_id: string
          max_advance_days: number
          min_notice_minutes: number
          slot_step_minutes: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          buffer_minutes?: number
          business_id: string
          max_advance_days?: number
          min_notice_minutes?: number
          slot_step_minutes?: number
          updated_at?: string
        }
        Update: {
          buffer_minutes?: number
          business_id?: string
          max_advance_days?: number
          min_notice_minutes?: number
          slot_step_minutes?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_settings_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      bookings: {
        Row: {
          booking_date: string
          booking_time: string
          business_id: string
          busy_until: string
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          checkout_id: string | null
          completion_confirmed_at: string | null
          completion_due_at: string | null
          created_at: string | null
          currency: string | null
          customer_time_zone: string | null
          decided_at: string | null
          decision_reason: string | null
          duration_minutes: number
          ends_at: string
          id: string
          mode: string
          not_completed_reason: string | null
          payment_expires_at: string | null
          payment_method: string | null
          payment_reference: string | null
          price: number | null
          refund_95_processed_at: string | null
          refund_95_processed_by: string | null
          refund_95_status: string
          service_id: string | null
          starts_at: string
          status: string
          time_zone: string
          updated_at: string
          user_id: string
          zone_assumed: boolean
        }
        ComputedFields: never
        Insert: {
          booking_date: string
          booking_time: string
          business_id: string
          busy_until: string
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          checkout_id?: string | null
          completion_confirmed_at?: string | null
          completion_due_at?: string | null
          created_at?: string | null
          currency?: string | null
          customer_time_zone?: string | null
          decided_at?: string | null
          decision_reason?: string | null
          duration_minutes: number
          ends_at: string
          id?: string
          mode?: string
          not_completed_reason?: string | null
          payment_expires_at?: string | null
          payment_method?: string | null
          payment_reference?: string | null
          price?: number | null
          refund_95_processed_at?: string | null
          refund_95_processed_by?: string | null
          refund_95_status?: string
          service_id?: string | null
          starts_at: string
          status?: string
          time_zone: string
          updated_at?: string
          user_id: string
          zone_assumed?: boolean
        }
        Update: {
          booking_date?: string
          booking_time?: string
          business_id?: string
          busy_until?: string
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          checkout_id?: string | null
          completion_confirmed_at?: string | null
          completion_due_at?: string | null
          created_at?: string | null
          currency?: string | null
          customer_time_zone?: string | null
          decided_at?: string | null
          decision_reason?: string | null
          duration_minutes?: number
          ends_at?: string
          id?: string
          mode?: string
          not_completed_reason?: string | null
          payment_expires_at?: string | null
          payment_method?: string | null
          payment_reference?: string | null
          price?: number | null
          refund_95_processed_at?: string | null
          refund_95_processed_by?: string | null
          refund_95_status?: string
          service_id?: string | null
          starts_at?: string
          status?: string
          time_zone?: string
          updated_at?: string
          user_id?: string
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
            foreignKeyName: "bookings_checkout_id_fkey"
            columns: ["checkout_id"]
            isOneToOne: false
            referencedRelation: "payment_checkouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_refund_95_processed_by_fkey"
            columns: ["refund_95_processed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_refund_95_processed_by_fkey"
            columns: ["refund_95_processed_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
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
      business_ai_credit_packs: {
        Row: {
          code: string
          created_at: string
          credits: number
          currency: string
          is_active: boolean
          name: string
          price_cents: number
          sort_order: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          credits: number
          currency?: string
          is_active?: boolean
          name: string
          price_cents: number
          sort_order?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          code?: string
          created_at?: string
          credits?: number
          currency?: string
          is_active?: boolean
          name?: string
          price_cents?: number
          sort_order?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      business_ai_sessions: {
        Row: {
          advanced_units_used: number
          expires_at: string
          id: string
          organization_id: string
          started_at: string
          units_used: number
        }
        ComputedFields: never
        Insert: {
          advanced_units_used?: number
          expires_at: string
          id?: string
          organization_id: string
          started_at?: string
          units_used?: number
        }
        Update: {
          advanced_units_used?: number
          expires_at?: string
          id?: string
          organization_id?: string
          started_at?: string
          units_used?: number
        }
        Relationships: [
          {
            foreignKeyName: "business_ai_sessions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      business_ai_turns: {
        Row: {
          created_at: string
          estimated_input_tokens: number
          expires_at: string
          feature: string
          held_units: number
          id: string
          input_tokens: number | null
          is_advanced: boolean
          max_output_tokens: number
          model_id: string
          organization_id: string
          output_tokens: number | null
          prompt_version: string | null
          release_reason: string | null
          session_id: string | null
          settled_at: string | null
          settled_model_id: string | null
          settled_units: number | null
          source: string
          status: string
          tokens_estimated: boolean
          user_id: string | null
          week_start: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          estimated_input_tokens: number
          expires_at: string
          feature: string
          held_units: number
          id?: string
          input_tokens?: number | null
          is_advanced?: boolean
          max_output_tokens: number
          model_id: string
          organization_id: string
          output_tokens?: number | null
          prompt_version?: string | null
          release_reason?: string | null
          session_id?: string | null
          settled_at?: string | null
          settled_model_id?: string | null
          settled_units?: number | null
          source: string
          status?: string
          tokens_estimated?: boolean
          user_id?: string | null
          week_start?: string | null
        }
        Update: {
          created_at?: string
          estimated_input_tokens?: number
          expires_at?: string
          feature?: string
          held_units?: number
          id?: string
          input_tokens?: number | null
          is_advanced?: boolean
          max_output_tokens?: number
          model_id?: string
          organization_id?: string
          output_tokens?: number | null
          prompt_version?: string | null
          release_reason?: string | null
          session_id?: string | null
          settled_at?: string | null
          settled_model_id?: string | null
          settled_units?: number | null
          source?: string
          status?: string
          tokens_estimated?: boolean
          user_id?: string | null
          week_start?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "business_ai_turns_feature_fkey"
            columns: ["feature"]
            isOneToOne: false
            referencedRelation: "ai_credit_costs"
            referencedColumns: ["feature_key"]
          },
          {
            foreignKeyName: "business_ai_turns_model_id_fkey"
            columns: ["model_id"]
            isOneToOne: false
            referencedRelation: "ai_model_prices"
            referencedColumns: ["model_id"]
          },
          {
            foreignKeyName: "business_ai_turns_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_ai_turns_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "business_ai_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_ai_turns_settled_model_id_fkey"
            columns: ["settled_model_id"]
            isOneToOne: false
            referencedRelation: "ai_model_prices"
            referencedColumns: ["model_id"]
          },
        ]
      }
      business_ai_wallet_entries: {
        Row: {
          actor_id: string | null
          amount: number
          balance_after: number
          created_at: string
          id: string
          kind: string
          organization_id: string
          purchase_id: string | null
          reason: string | null
          reservation_id: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          amount: number
          balance_after: number
          created_at?: string
          id?: string
          kind: string
          organization_id: string
          purchase_id?: string | null
          reason?: string | null
          reservation_id?: string | null
        }
        Update: {
          actor_id?: string | null
          amount?: number
          balance_after?: number
          created_at?: string
          id?: string
          kind?: string
          organization_id?: string
          purchase_id?: string | null
          reason?: string | null
          reservation_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "business_ai_wallet_entries_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      business_ai_wallets: {
        Row: {
          balance: number
          created_at: string
          lifetime_purchased: number
          lifetime_used: number
          organization_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          balance?: number
          created_at?: string
          lifetime_purchased?: number
          lifetime_used?: number
          organization_id: string
          updated_at?: string
        }
        Update: {
          balance?: number
          created_at?: string
          lifetime_purchased?: number
          lifetime_used?: number
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_ai_wallets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      business_ai_weeks: {
        Row: {
          advanced_units_used: number
          organization_id: string
          units_used: number
          week_end: string
          week_start: string
        }
        ComputedFields: never
        Insert: {
          advanced_units_used?: number
          organization_id: string
          units_used?: number
          week_end: string
          week_start: string
        }
        Update: {
          advanced_units_used?: number
          organization_id?: string
          units_used?: number
          week_end?: string
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_ai_weeks_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      business_audience_groups: {
        Row: {
          dimension: string
          key: string
          members: number
          scope: string
        }
        ComputedFields: never
        Insert: {
          dimension: string
          key: string
          members: number
          scope?: string
        }
        Update: {
          dimension?: string
          key?: string
          members?: number
          scope?: string
        }
        Relationships: []
      }
      business_audience_runs: {
        Row: {
          computed_at: string
          groups: number
          id: number
          members: number
          requested_by: string | null
          talents: number
        }
        ComputedFields: never
        Insert: {
          computed_at?: string
          groups: number
          id?: never
          members: number
          requested_by?: string | null
          talents: number
        }
        Update: {
          computed_at?: string
          groups?: number
          id?: never
          members?: number
          requested_by?: string | null
          talents?: number
        }
        Relationships: []
      }
      business_credit_checkouts: {
        Row: {
          amount_cents: number
          created_at: string
          created_by: string | null
          credits: number
          currency: string
          id: string
          organization_id: string
          pack_code: string | null
          pack_name: string
          payment_intent: string | null
          session_id: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          created_by?: string | null
          credits: number
          currency?: string
          id?: string
          organization_id: string
          pack_code?: string | null
          pack_name: string
          payment_intent?: string | null
          session_id?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          created_by?: string | null
          credits?: number
          currency?: string
          id?: string
          organization_id?: string
          pack_code?: string | null
          pack_name?: string
          payment_intent?: string | null
          session_id?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_credit_checkouts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_credit_checkouts_pack_code_fkey"
            columns: ["pack_code"]
            isOneToOne: false
            referencedRelation: "business_ai_credit_packs"
            referencedColumns: ["code"]
          },
        ]
      }
      business_credit_purchases: {
        Row: {
          actor_id: string | null
          amount_cents: number
          checkout_id: string | null
          created_at: string
          credits: number
          currency: string
          id: string
          note: string | null
          organization_id: string | null
          organization_name: string
          pack_code: string | null
          pack_name: string
          request_id: string | null
          reversal_kind: string | null
          reversed_at: string | null
          source: string
          status: string
          stripe_payment_intent: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          amount_cents: number
          checkout_id?: string | null
          created_at?: string
          credits: number
          currency?: string
          id?: string
          note?: string | null
          organization_id?: string | null
          organization_name: string
          pack_code?: string | null
          pack_name: string
          request_id?: string | null
          reversal_kind?: string | null
          reversed_at?: string | null
          source: string
          status?: string
          stripe_payment_intent?: string | null
        }
        Update: {
          actor_id?: string | null
          amount_cents?: number
          checkout_id?: string | null
          created_at?: string
          credits?: number
          currency?: string
          id?: string
          note?: string | null
          organization_id?: string | null
          organization_name?: string
          pack_code?: string | null
          pack_name?: string
          request_id?: string | null
          reversal_kind?: string | null
          reversed_at?: string | null
          source?: string
          status?: string
          stripe_payment_intent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "business_credit_purchases_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_credit_purchases_pack_code_fkey"
            columns: ["pack_code"]
            isOneToOne: false
            referencedRelation: "business_ai_credit_packs"
            referencedColumns: ["code"]
          },
        ]
      }
      business_credit_requests: {
        Row: {
          amount_cents: number
          created_at: string
          credits: number
          currency: string
          id: string
          organization_id: string
          pack_code: string | null
          pack_name: string
          reference: string
          requested_by: string | null
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          credits: number
          currency?: string
          id?: string
          organization_id: string
          pack_code?: string | null
          pack_name: string
          reference: string
          requested_by?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          credits?: number
          currency?: string
          id?: string
          organization_id?: string
          pack_code?: string | null
          pack_name?: string
          reference?: string
          requested_by?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_credit_requests_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_credit_requests_pack_code_fkey"
            columns: ["pack_code"]
            isOneToOne: false
            referencedRelation: "business_ai_credit_packs"
            referencedColumns: ["code"]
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
        ComputedFields: never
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
      business_followers_backup_20261023: {
        Row: {
          backed_up_at: string | null
          business_id: string | null
          created_at: string | null
          id: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          backed_up_at?: string | null
          business_id?: string | null
          created_at?: string | null
          id?: string | null
          user_id?: string | null
        }
        Update: {
          backed_up_at?: string | null
          business_id?: string | null
          created_at?: string | null
          id?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      business_plan_checkouts: {
        Row: {
          amount_cents: number
          created_at: string
          created_by: string | null
          currency: string
          duration_months: number
          id: string
          organization_id: string
          payment_intent: string | null
          plan_code: string
          plan_name: string
          session_id: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          created_by?: string | null
          currency?: string
          duration_months: number
          id?: string
          organization_id: string
          payment_intent?: string | null
          plan_code: string
          plan_name: string
          session_id?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          created_by?: string | null
          currency?: string
          duration_months?: number
          id?: string
          organization_id?: string
          payment_intent?: string | null
          plan_code?: string
          plan_name?: string
          session_id?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_plan_checkouts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_plan_checkouts_plan_code_fkey"
            columns: ["plan_code"]
            isOneToOne: false
            referencedRelation: "business_plans"
            referencedColumns: ["code"]
          },
        ]
      }
      business_plan_payments: {
        Row: {
          actor_id: string | null
          amount_cents: number
          checkout_id: string | null
          created_at: string
          currency: string
          duration_months: number
          id: string
          note: string | null
          organization_id: string | null
          organization_name: string
          period_end: string
          period_start: string
          plan_code: string
          plan_name: string
          request_id: string | null
          reversal_kind: string | null
          reversed_at: string | null
          source: string
          status: string
          stripe_payment_intent: string | null
          business_plan_remove_time: undefined | null
        }
        ComputedFields: "business_plan_remove_time"
        Insert: {
          actor_id?: string | null
          amount_cents: number
          checkout_id?: string | null
          created_at?: string
          currency?: string
          duration_months: number
          id?: string
          note?: string | null
          organization_id?: string | null
          organization_name: string
          period_end: string
          period_start: string
          plan_code: string
          plan_name: string
          request_id?: string | null
          reversal_kind?: string | null
          reversed_at?: string | null
          source: string
          status?: string
          stripe_payment_intent?: string | null
        }
        Update: {
          actor_id?: string | null
          amount_cents?: number
          checkout_id?: string | null
          created_at?: string
          currency?: string
          duration_months?: number
          id?: string
          note?: string | null
          organization_id?: string | null
          organization_name?: string
          period_end?: string
          period_start?: string
          plan_code?: string
          plan_name?: string
          request_id?: string | null
          reversal_kind?: string | null
          reversed_at?: string | null
          source?: string
          status?: string
          stripe_payment_intent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "business_plan_payments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_plan_payments_plan_code_fkey"
            columns: ["plan_code"]
            isOneToOne: false
            referencedRelation: "business_plans"
            referencedColumns: ["code"]
          },
        ]
      }
      business_plan_requests: {
        Row: {
          amount_cents: number
          created_at: string
          currency: string
          duration_months: number
          id: string
          organization_id: string
          plan_code: string
          plan_name: string
          reference: string
          requested_by: string | null
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          currency?: string
          duration_months: number
          id?: string
          organization_id: string
          plan_code: string
          plan_name: string
          reference: string
          requested_by?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          currency?: string
          duration_months?: number
          id?: string
          organization_id?: string
          plan_code?: string
          plan_name?: string
          reference?: string
          requested_by?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_plan_requests_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_plan_requests_plan_code_fkey"
            columns: ["plan_code"]
            isOneToOne: false
            referencedRelation: "business_plans"
            referencedColumns: ["code"]
          },
        ]
      }
      business_plan_settings: {
        Row: {
          id: boolean
          launched_at: string | null
          trial_days: number
          trial_plan_code: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          launched_at?: string | null
          trial_days?: number
          trial_plan_code: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          id?: boolean
          launched_at?: string | null
          trial_days?: number
          trial_plan_code?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "business_plan_settings_trial_plan_code_fkey"
            columns: ["trial_plan_code"]
            isOneToOne: false
            referencedRelation: "business_plans"
            referencedColumns: ["code"]
          },
        ]
      }
      business_plans: {
        Row: {
          ai_plan_code: string
          code: string
          created_at: string
          currency: string
          duration_months: number
          featured: boolean
          includes_panfilo: boolean
          includes_talents: boolean
          is_active: boolean
          max_members: number
          max_open_jobs: number
          name: string
          price_cents: number
          sort_order: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          ai_plan_code?: string
          code: string
          created_at?: string
          currency?: string
          duration_months: number
          featured?: boolean
          includes_panfilo?: boolean
          includes_talents?: boolean
          is_active?: boolean
          max_members: number
          max_open_jobs: number
          name: string
          price_cents: number
          sort_order?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          ai_plan_code?: string
          code?: string
          created_at?: string
          currency?: string
          duration_months?: number
          featured?: boolean
          includes_panfilo?: boolean
          includes_talents?: boolean
          is_active?: boolean
          max_members?: number
          max_open_jobs?: number
          name?: string
          price_cents?: number
          sort_order?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "business_plans_ai_plan_code_fkey"
            columns: ["ai_plan_code"]
            isOneToOne: false
            referencedRelation: "ai_plans"
            referencedColumns: ["code"]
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
        ComputedFields: never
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
      business_profiles_identity_backup_20261023: {
        Row: {
          address: string | null
          admin_message: string | null
          backed_up_at: string | null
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
          followers_count: number | null
          id: string | null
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
        ComputedFields: never
        Insert: {
          address?: string | null
          admin_message?: string | null
          backed_up_at?: string | null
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
          followers_count?: number | null
          id?: string | null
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
          backed_up_at?: string | null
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
          followers_count?: number | null
          id?: string | null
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
        Relationships: []
      }
      business_rollback_20261106160000: {
        Row: {
          definition: NonNullable<Json>
          saved_at: string
          signature: string
        }
        ComputedFields: never
        Insert: {
          definition: NonNullable<Json>
          saved_at?: string
          signature: string
        }
        Update: {
          definition?: NonNullable<Json>
          saved_at?: string
          signature?: string
        }
        Relationships: []
      }
      business_rollback_20261107140000: {
        Row: {
          definition: NonNullable<Json>
          saved_at: string
          signature: string
        }
        ComputedFields: never
        Insert: {
          definition: NonNullable<Json>
          saved_at?: string
          signature: string
        }
        Update: {
          definition?: NonNullable<Json>
          saved_at?: string
          signature?: string
        }
        Relationships: []
      }
      business_rollback_20261107210000: {
        Row: {
          definition: NonNullable<Json>
          saved_at: string
          signature: string
        }
        ComputedFields: never
        Insert: {
          definition: NonNullable<Json>
          saved_at?: string
          signature: string
        }
        Update: {
          definition?: NonNullable<Json>
          saved_at?: string
          signature?: string
        }
        Relationships: []
      }
      business_settings: {
        Row: {
          description: string | null
          is_public: boolean
          key: string
          updated_at: string
          updated_by: string | null
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          description?: string | null
          is_public?: boolean
          key: string
          updated_at?: string
          updated_by?: string | null
          value: NonNullable<Json>
        }
        Update: {
          description?: string | null
          is_public?: boolean
          key?: string
          updated_at?: string
          updated_by?: string | null
          value?: NonNullable<Json>
        }
        Relationships: []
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
        ComputedFields: never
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
      chat_sequences: {
        Row: {
          conversation_key: string
          last_seq: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          conversation_key: string
          last_seq?: number
          updated_at?: string
        }
        Update: {
          conversation_key?: string
          last_seq?: number
          updated_at?: string
        }
        Relationships: []
      }
      checkpoint_blobs: {
        Row: {
          blob: string | null
          channel: string
          checkpoint_ns: string
          thread_id: string
          type: string
          version: string
        }
        ComputedFields: never
        Insert: {
          blob?: string | null
          channel: string
          checkpoint_ns?: string
          thread_id: string
          type: string
          version: string
        }
        Update: {
          blob?: string | null
          channel?: string
          checkpoint_ns?: string
          thread_id?: string
          type?: string
          version?: string
        }
        Relationships: []
      }
      checkpoint_migrations: {
        Row: {
          v: number
        }
        ComputedFields: never
        Insert: {
          v: number
        }
        Update: {
          v?: number
        }
        Relationships: []
      }
      checkpoint_writes: {
        Row: {
          blob: string
          channel: string
          checkpoint_id: string
          checkpoint_ns: string
          idx: number
          task_id: string
          task_path: string
          thread_id: string
          type: string | null
        }
        ComputedFields: never
        Insert: {
          blob: string
          channel: string
          checkpoint_id: string
          checkpoint_ns?: string
          idx: number
          task_id: string
          task_path?: string
          thread_id: string
          type?: string | null
        }
        Update: {
          blob?: string
          channel?: string
          checkpoint_id?: string
          checkpoint_ns?: string
          idx?: number
          task_id?: string
          task_path?: string
          thread_id?: string
          type?: string | null
        }
        Relationships: []
      }
      checkpoints: {
        Row: {
          checkpoint: NonNullable<Json>
          checkpoint_id: string
          checkpoint_ns: string
          metadata: NonNullable<Json>
          parent_checkpoint_id: string | null
          thread_id: string
          type: string | null
        }
        ComputedFields: never
        Insert: {
          checkpoint: NonNullable<Json>
          checkpoint_id: string
          checkpoint_ns?: string
          metadata?: NonNullable<Json>
          parent_checkpoint_id?: string | null
          thread_id: string
          type?: string | null
        }
        Update: {
          checkpoint?: NonNullable<Json>
          checkpoint_id?: string
          checkpoint_ns?: string
          metadata?: NonNullable<Json>
          parent_checkpoint_id?: string | null
          thread_id?: string
          type?: string | null
        }
        Relationships: []
      }
      comment_blog_mentions: {
        Row: {
          article_id: string
          author_id: string
          comment_id: string
          created_at: string
        }
        ComputedFields: never
        Insert: {
          article_id: string
          author_id: string
          comment_id: string
          created_at?: string
        }
        Update: {
          article_id?: string
          author_id?: string
          comment_id?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "comment_blog_mentions_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "blog_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comment_blog_mentions_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comment_blog_mentions_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comment_blog_mentions_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "comments"
            referencedColumns: ["id"]
          },
        ]
      }
      comment_dislikes: {
        Row: {
          author_id: string
          comment_id: string
          created_at: string | null
          id: string
        }
        ComputedFields: never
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
            foreignKeyName: "comment_dislikes_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comment_dislikes_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comment_dislikes_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "comments"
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
        ComputedFields: never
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
      comment_mentions: {
        Row: {
          author_id: string
          comment_id: string
          created_at: string
          mentioned_user_id: string
        }
        ComputedFields: never
        Insert: {
          author_id: string
          comment_id: string
          created_at?: string
          mentioned_user_id: string
        }
        Update: {
          author_id?: string
          comment_id?: string
          created_at?: string
          mentioned_user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "comment_mentions_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comment_mentions_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comment_mentions_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comment_mentions_mentioned_user_id_fkey"
            columns: ["mentioned_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comment_mentions_mentioned_user_id_fkey"
            columns: ["mentioned_user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      comments: {
        Row: {
          author_id: string
          content: string
          media_url: string | null
          created_at: string | null
          dislikes_count: number
          id: string
          likes_count: number
          parent_id: string | null
          post_id: string | null
          short_id: string | null
          story_id: string | null
        }
        ComputedFields: never
        Insert: {
          author_id: string
          content: string
          media_url?: string | null
          created_at?: string | null
          dislikes_count?: number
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
          media_url?: string | null
          created_at?: string | null
          dislikes_count?: number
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
        ComputedFields: never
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
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          actor_role: string
          city?: string | null
          city_key?: never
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
          city_key?: never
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
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          body: string
          city?: string | null
          city_key?: never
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
          city_key?: never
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
        ComputedFields: never
        Insert: {
          amount: number
          beneficiary_amount?: number | null
          city?: string | null
          city_key?: never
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
          source_type?: never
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
          city_key?: never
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
          source_type?: never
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
          created_at: string | null
          created_by: string | null
          description: string | null
          event_id: string | null
          flag: string | null
          host_country_code: string | null
          id: string
          member_count: number | null
          members_count: number | null
          name: string | null
          origin_country_code: string | null
          system_key: string | null
        }
        ComputedFields: never
        Insert: {
          banner_url?: string | null
          category?: string | null
          color?: string | null
          community_id?: string | null
          country_code?: string | null
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          event_id?: string | null
          flag?: string | null
          host_country_code?: string | null
          id?: string
          member_count?: number | null
          members_count?: number | null
          name?: string | null
          origin_country_code?: string | null
          system_key?: string | null
        }
        Update: {
          banner_url?: string | null
          category?: string | null
          color?: string | null
          community_id?: string | null
          country_code?: string | null
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          event_id?: string | null
          flag?: string | null
          host_country_code?: string | null
          id?: string
          member_count?: number | null
          members_count?: number | null
          name?: string | null
          origin_country_code?: string | null
          system_key?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "community_groups_community_id_fkey"
            columns: ["community_id"]
            isOneToOne: false
            referencedRelation: "communities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_groups_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_groups_host_country_code_fkey"
            columns: ["host_country_code"]
            isOneToOne: false
            referencedRelation: "path_country_codes"
            referencedColumns: ["iso2"]
          },
          {
            foreignKeyName: "community_groups_origin_country_code_fkey"
            columns: ["origin_country_code"]
            isOneToOne: false
            referencedRelation: "path_country_codes"
            referencedColumns: ["iso2"]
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
          evidence: NonNullable<Json>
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
        ComputedFields: never
        Insert: {
          category: string
          city?: string | null
          city_key?: never
          country_id: string
          created_at?: string
          description: string
          event_id?: string | null
          evidence?: NonNullable<Json>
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
          city_key?: never
          country_id?: string
          created_at?: string
          description?: string
          event_id?: string | null
          evidence?: NonNullable<Json>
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
        ComputedFields: never
        Insert: {
          city: string
          city_key?: never
          community_id: string
          created_at?: string
          id?: string
          status?: string
          updated_at?: string
        }
        Update: {
          city?: string
          city_key?: never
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
        ComputedFields: never
        Insert: {
          city?: string | null
          city_key?: never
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
          city_key?: never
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
        ComputedFields: never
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
          stats: NonNullable<Json>
          status: string
          submitted_at: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          challenges?: string | null
          city?: string | null
          city_key?: never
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
          stats?: NonNullable<Json>
          status?: string
          submitted_at?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          challenges?: string | null
          city?: string | null
          city_key?: never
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
          stats?: NonNullable<Json>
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
          metadata: NonNullable<Json>
          revoked_at: string | null
          revoked_by: string | null
          role: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string
          assigned_by?: string | null
          city?: string | null
          city_key?: never
          country_id?: string | null
          event_id?: string | null
          expires_at?: string | null
          id?: string
          metadata?: NonNullable<Json>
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
          city_key?: never
          country_id?: string | null
          event_id?: string | null
          expires_at?: string | null
          id?: string
          metadata?: NonNullable<Json>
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        Relationships: [
          {
            foreignKeyName: "crypto_assets_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crypto_assets_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crypto_assets_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crypto_assets_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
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
        ComputedFields: never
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
          {
            foreignKeyName: "crypto_networks_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crypto_networks_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crypto_networks_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crypto_networks_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      dating_likes: {
        Row: {
          created_at: string
          liked_id: string
          liker_id: string
        }
        ComputedFields: never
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
          countries_to_visit: string[]
          created_at: string
          instagram: string | null
          interested_in: string | null
          interests: string[]
          looking_for: string
          participating: boolean
          updated_at: string
          user_id: string
          whatsapp: string | null
        }
        ComputedFields: never
        Insert: {
          countries_to_visit?: string[]
          created_at?: string
          instagram?: string | null
          interested_in?: string | null
          interests?: string[]
          looking_for?: string
          participating?: boolean
          updated_at?: string
          user_id: string
          whatsapp?: string | null
        }
        Update: {
          countries_to_visit?: string[]
          created_at?: string
          instagram?: string | null
          interested_in?: string | null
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
      device_push_tokens: {
        Row: {
          app_version: string
          created_at: string
          last_seen_at: string
          platform: string
          session_id: string | null
          token: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          app_version?: string
          created_at?: string
          last_seen_at?: string
          platform: string
          session_id?: string | null
          token: string
          user_id: string
        }
        Update: {
          app_version?: string
          created_at?: string
          last_seen_at?: string
          platform?: string
          session_id?: string | null
          token?: string
          user_id?: string
        }
        Relationships: []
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
          sequence: number | null
          story_id: string | null
          story_preview_url: string | null
        }
        ComputedFields: never
        Insert: {
          accommodation_id?: string | null
          business_id?: string | null
          content: string
          created_at?: string
          id?: string
          is_read?: boolean | null
          receiver_id: string
          sender_id: string
          sequence?: number | null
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
          sequence?: number | null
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
        ComputedFields: never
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
      engagement_ingest_receipts: {
        Row: {
          event_id: string
          kind: number
          received_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          event_id: string
          kind?: number
          received_at?: string
          user_id: string
        }
        Update: {
          event_id?: string
          kind?: number
          received_at?: string
          user_id?: string
        }
        Relationships: []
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
        ComputedFields: never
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
        ComputedFields: never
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
      fin_rollback_20261106170000: {
        Row: {
          definition: string
          name: string
          saved_at: string
        }
        ComputedFields: never
        Insert: {
          definition: string
          name: string
          saved_at?: string
        }
        Update: {
          definition?: string
          name?: string
          saved_at?: string
        }
        Relationships: []
      }
      fin_rollback_20261106170400: {
        Row: {
          definition: string
          name: string
          saved_at: string
        }
        ComputedFields: never
        Insert: {
          definition: string
          name: string
          saved_at?: string
        }
        Update: {
          definition?: string
          name?: string
          saved_at?: string
        }
        Relationships: []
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
          metadata: NonNullable<Json>
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          actor_role?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type: string
          id?: never
          ip_address?: string | null
          metadata?: NonNullable<Json>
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
          metadata?: NonNullable<Json>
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
          metadata: NonNullable<Json>
          occurred_at: string
          period_id: string | null
          pricing_plan_id: string | null
          reverses_transaction_id: string | null
          settles_transaction_id: string | null
          subject_user_id: string | null
        }
        ComputedFields: never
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
          metadata?: NonNullable<Json>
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
          metadata?: NonNullable<Json>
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
      first_visit_guide_progress: {
        Row: {
          chapter: string
          done: boolean
          step: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          chapter: string
          done?: boolean
          step?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          chapter?: string
          done?: boolean
          step?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      geo_city_index: {
        Row: {
          city_ids: number[]
          country_code: string
          names_pt: string[]
        }
        ComputedFields: never
        Insert: {
          city_ids: number[]
          country_code: string
          names_pt: string[]
        }
        Update: {
          city_ids?: number[]
          country_code?: string
          names_pt?: string[]
        }
        Relationships: []
      }
      geo_country_names: {
        Row: {
          iso2: string
          name_norm: string
        }
        ComputedFields: never
        Insert: {
          iso2: string
          name_norm: string
        }
        Update: {
          iso2?: string
          name_norm?: string
        }
        Relationships: [
          {
            foreignKeyName: "geo_country_names_iso2_fkey"
            columns: ["iso2"]
            isOneToOne: false
            referencedRelation: "path_country_codes"
            referencedColumns: ["iso2"]
          },
        ]
      }
      geo_pin_comments: {
        Row: {
          body: string
          created_at: string
          id: string
          pin_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          pin_id: string
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          pin_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "geo_pin_comments_pin_id_fkey"
            columns: ["pin_id"]
            isOneToOne: false
            referencedRelation: "geo_pins"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "geo_pin_comments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "geo_pin_comments_user_id_fkey"
            columns: ["user_id"]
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
        ComputedFields: never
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
        }
        ComputedFields: never
        Insert: {
          accuracy?: number | null
          altitude?: number | null
          anchor_id?: string | null
          created_at?: string
          expires_at?: string | null
          geom?: never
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
        }
        Update: {
          accuracy?: number | null
          altitude?: number | null
          anchor_id?: string | null
          created_at?: string
          expires_at?: string | null
          geom?: never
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
        ComputedFields: never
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
          event_id: string | null
          expires_at: string
          group_id: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          color?: string | null
          created_at?: string | null
          created_by: string
          deleted_at?: string | null
          event_id?: string | null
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
          event_id?: string | null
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
            foreignKeyName: "group_topics_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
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
      immigration_assessment_pathways: {
        Row: {
          assessment_id: string
          eligibility: string
          estimated_cost: Json | null
          estimated_timeline: Json | null
          id: string
          name: string
          rank: number
          requirements: NonNullable<Json>
          risks: NonNullable<Json>
          source_ids: string[]
          steps: NonNullable<Json>
          summary: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assessment_id: string
          eligibility: string
          estimated_cost?: Json | null
          estimated_timeline?: Json | null
          id?: string
          name: string
          rank: number
          requirements?: NonNullable<Json>
          risks?: NonNullable<Json>
          source_ids?: string[]
          steps?: NonNullable<Json>
          summary: string
          user_id: string
        }
        Update: {
          assessment_id?: string
          eligibility?: string
          estimated_cost?: Json | null
          estimated_timeline?: Json | null
          id?: string
          name?: string
          rank?: number
          requirements?: NonNullable<Json>
          risks?: NonNullable<Json>
          source_ids?: string[]
          steps?: NonNullable<Json>
          summary?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "immigration_assessment_pathways_assessment_id_fkey"
            columns: ["assessment_id"]
            isOneToOne: false
            referencedRelation: "immigration_assessments"
            referencedColumns: ["id"]
          },
        ]
      }
      immigration_assessments: {
        Row: {
          created_at: string
          destination_code: string | null
          destination_country: string
          disclaimer: string
          id: string
          input_tokens: number | null
          issued_at: string
          model_id: string
          next_actions: NonNullable<Json>
          origin_country: string | null
          output_tokens: number | null
          profile_snapshot: NonNullable<Json>
          prompt_version: string
          purpose: string | null
          source_ids: string[]
          summary: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          destination_code?: string | null
          destination_country: string
          disclaimer: string
          id?: string
          input_tokens?: number | null
          issued_at: string
          model_id: string
          next_actions?: NonNullable<Json>
          origin_country?: string | null
          output_tokens?: number | null
          profile_snapshot?: NonNullable<Json>
          prompt_version: string
          purpose?: string | null
          source_ids?: string[]
          summary: string
          user_id: string
        }
        Update: {
          created_at?: string
          destination_code?: string | null
          destination_country?: string
          disclaimer?: string
          id?: string
          input_tokens?: number | null
          issued_at?: string
          model_id?: string
          next_actions?: NonNullable<Json>
          origin_country?: string | null
          output_tokens?: number | null
          profile_snapshot?: NonNullable<Json>
          prompt_version?: string
          purpose?: string | null
          source_ids?: string[]
          summary?: string
          user_id?: string
        }
        Relationships: []
      }
      immitrip_plan_tiers: {
        Row: {
          plan_code: string
          tier: string
        }
        ComputedFields: never
        Insert: {
          plan_code: string
          tier: string
        }
        Update: {
          plan_code?: string
          tier?: string
        }
        Relationships: []
      }
      immitrip_tier_features: {
        Row: {
          ai_briefing: boolean
          assessments_per_month: number
          dashboard_assistant: boolean
          job_matching: boolean
          tier: string
        }
        ComputedFields: never
        Insert: {
          ai_briefing?: boolean
          assessments_per_month: number
          dashboard_assistant?: boolean
          job_matching?: boolean
          tier: string
        }
        Update: {
          ai_briefing?: boolean
          assessments_per_month?: number
          dashboard_assistant?: boolean
          job_matching?: boolean
          tier?: string
        }
        Relationships: []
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
        ComputedFields: never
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
      journey_ai_instruction_usage: {
        Row: {
          ai_feature: string
          created_at: string
          id: string
          instruction_id: string | null
          instruction_title: string
        }
        ComputedFields: never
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
        ComputedFields: never
        Insert: {
          category?: string
          content: string
          content_tsv?: never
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
          content_tsv?: never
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
          discovery_chat_messages: NonNullable<Json>
          discovery_completed_at: string | null
          discovery_plan: string | null
          interview_chat_messages: NonNullable<Json>
          interview_chat_mode: string
          interview_chat_role: string
          interview_prep_content: string | null
          situation_analysis: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          discovery_chat_messages?: NonNullable<Json>
          discovery_completed_at?: string | null
          discovery_plan?: string | null
          interview_chat_messages?: NonNullable<Json>
          interview_chat_mode?: string
          interview_chat_role?: string
          interview_prep_content?: string | null
          situation_analysis?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          discovery_chat_messages?: NonNullable<Json>
          discovery_completed_at?: string | null
          discovery_plan?: string | null
          interview_chat_messages?: NonNullable<Json>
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
        ComputedFields: never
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
      journey_audit_events: {
        Row: {
          action: string
          actor: string
          created_at: string
          details: NonNullable<Json>
          entity: string
          entity_id: string | null
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor: string
          created_at?: string
          details?: NonNullable<Json>
          entity: string
          entity_id?: string | null
          id?: string
          user_id: string
        }
        Update: {
          action?: string
          actor?: string
          created_at?: string
          details?: NonNullable<Json>
          entity?: string
          entity_id?: string | null
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      journey_budget_items: {
        Row: {
          category: string
          created_at: string
          currency: string
          id: string
          label: string
          notes: string | null
          planned_amount: number
          source: string
          source_ref: string | null
          stage: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          category?: string
          created_at?: string
          currency?: string
          id?: string
          label: string
          notes?: string | null
          planned_amount: number
          source?: string
          source_ref?: string | null
          stage?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          category?: string
          created_at?: string
          currency?: string
          id?: string
          label?: string
          notes?: string | null
          planned_amount?: number
          source?: string
          source_ref?: string | null
          stage?: string | null
          updated_at?: string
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
        ComputedFields: never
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
        ComputedFields: never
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
      journey_dependents: {
        Row: {
          age_band: string
          created_at: string
          id: string
          label: string
          needs_school: boolean
          needs_visa: boolean
          notes: string | null
          relationship: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          age_band: string
          created_at?: string
          id?: string
          label: string
          needs_school?: boolean
          needs_visa?: boolean
          notes?: string | null
          relationship: string
          updated_at?: string
          user_id: string
        }
        Update: {
          age_band?: string
          created_at?: string
          id?: string
          label?: string
          needs_school?: boolean
          needs_visa?: boolean
          notes?: string | null
          relationship?: string
          updated_at?: string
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
        ComputedFields: never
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
      journey_document_ai_reviews: {
        Row: {
          created_at: string
          document_id: string
          feedback: string
          file_sha256: string
          id: string
          issued_at: string
          model_id: string
          prompt_version: string
          storage_key: string
          suggestions: NonNullable<Json>
          user_id: string
          verdict: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          document_id: string
          feedback: string
          file_sha256: string
          id?: string
          issued_at: string
          model_id: string
          prompt_version: string
          storage_key: string
          suggestions?: NonNullable<Json>
          user_id: string
          verdict: string
        }
        Update: {
          created_at?: string
          document_id?: string
          feedback?: string
          file_sha256?: string
          id?: string
          issued_at?: string
          model_id?: string
          prompt_version?: string
          storage_key?: string
          suggestions?: NonNullable<Json>
          user_id?: string
          verdict?: string
        }
        Relationships: [
          {
            foreignKeyName: "journey_document_ai_reviews_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "journey_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "journey_document_ai_reviews_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "journey_document_ai_reviews_user_id_fkey"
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
        ComputedFields: never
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
        ComputedFields: never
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
        Relationships: [
          {
            foreignKeyName: "journey_documents_ai_review_id_fkey"
            columns: ["ai_review_id"]
            isOneToOne: false
            referencedRelation: "journey_document_ai_reviews"
            referencedColumns: ["id"]
          },
        ]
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
        ComputedFields: never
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
        ComputedFields: never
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
      journey_milestones: {
        Row: {
          created_at: string
          description: string | null
          id: string
          reached_at: string | null
          source: string
          source_ref: string | null
          stage: string | null
          target_date: string | null
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          reached_at?: string | null
          source?: string
          source_ref?: string | null
          stage?: string | null
          target_date?: string | null
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          reached_at?: string | null
          source?: string
          source_ref?: string | null
          stage?: string | null
          target_date?: string | null
          title?: string
          updated_at?: string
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
      journey_task_dependencies: {
        Row: {
          created_at: string
          depends_on_task_id: string
          task_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          depends_on_task_id: string
          task_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          depends_on_task_id?: string
          task_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "journey_task_dependencies_depends_on_task_id_fkey"
            columns: ["depends_on_task_id"]
            isOneToOne: false
            referencedRelation: "journey_tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "journey_task_dependencies_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "journey_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      journey_tasks: {
        Row: {
          category: string
          completed_at: string | null
          created_at: string
          description: string | null
          due_date: string | null
          id: string
          is_completed: boolean | null
          priority: string
          sort_order: number
          source: string
          source_ref: string | null
          stage: string | null
          status: string
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          category?: string
          completed_at?: string | null
          created_at?: string
          description?: string | null
          due_date?: string | null
          id?: string
          is_completed?: boolean | null
          priority?: string
          sort_order?: number
          source?: string
          source_ref?: string | null
          stage?: string | null
          status?: string
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          category?: string
          completed_at?: string | null
          created_at?: string
          description?: string | null
          due_date?: string | null
          id?: string
          is_completed?: boolean | null
          priority?: string
          sort_order?: number
          source?: string
          source_ref?: string | null
          stage?: string | null
          status?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      legal_seller: {
        Row: {
          company_name: string | null
          governing_law: string | null
          id: number
          registered_office: string | null
          registration_number: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          company_name?: string | null
          governing_law?: string | null
          id?: number
          registered_office?: string | null
          registration_number?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          company_name?: string | null
          governing_law?: string | null
          id?: number
          registered_office?: string | null
          registration_number?: string | null
          updated_at?: string
          updated_by?: string | null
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
          seller_id: string | null
          shipping_options: NonNullable<Json>
          status: string
          stock: number | null
          subcategory: string
          updated_at: string
        }
        ComputedFields: never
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
          seller_id?: string | null
          shipping_options?: NonNullable<Json>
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
          seller_id?: string | null
          shipping_options?: NonNullable<Json>
          status?: string
          stock?: number | null
          subcategory?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "market_items_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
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
      market_order_events: {
        Row: {
          actor_id: string | null
          actor_kind: string
          created_at: string
          from_status: string | null
          id: number
          kind: string
          note: string | null
          organization_id: string | null
          purchase_id: string
          to_status: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          actor_kind: string
          created_at?: string
          from_status?: string | null
          id?: never
          kind: string
          note?: string | null
          organization_id?: string | null
          purchase_id: string
          to_status?: string | null
        }
        Update: {
          actor_id?: string | null
          actor_kind?: string
          created_at?: string
          from_status?: string | null
          id?: never
          kind?: string
          note?: string | null
          organization_id?: string | null
          purchase_id?: string
          to_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "market_order_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "market_order_events_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "market_purchases"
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
          seller_id: string | null
          shipping_address: string | null
          status: string
          status_changed_at: string
          tracking_code: string | null
          unit_price: number | null
          updated_at: string
        }
        ComputedFields: never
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
          seller_id?: string | null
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
          seller_id?: string | null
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
            foreignKeyName: "market_purchases_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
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
        ComputedFields: never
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
      mentoring_presence_pings: {
        Row: {
          booking_id: string
          id: number
          mentor_id: string
          pinged_at: string
          session_id: string | null
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          id?: number
          mentor_id: string
          pinged_at?: string
          session_id?: string | null
        }
        Update: {
          booking_id?: string
          id?: number
          mentor_id?: string
          pinged_at?: string
          session_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mentoring_presence_pings_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mentoring_presence_pings_mentor_id_fkey"
            columns: ["mentor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mentoring_presence_pings_mentor_id_fkey"
            columns: ["mentor_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mentoring_presence_pings_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "mentoring_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      mentoring_sessions: {
        Row: {
          attempts: number
          booking_id: string | null
          business_id: string | null
          client_id: string | null
          client_joined_at: string | null
          client_participant_id: string | null
          client_token_sealed: string | null
          close_reason: string | null
          close_state: string
          closed_at: string | null
          created_at: string
          duration_minutes: number
          ends_at: string
          id: string
          last_error: string | null
          lease_token: string | null
          lease_until: string | null
          mentor_id: string | null
          mentor_joined_at: string | null
          mentor_participant_id: string | null
          mentor_token_sealed: string | null
          next_attempt_at: string
          provider_meeting_id: string | null
          provision_state: string
          starts_at: string
          status: string
          time_zone: string
          tokens_issued_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          booking_id?: string | null
          business_id?: string | null
          client_id?: string | null
          client_joined_at?: string | null
          client_participant_id?: string | null
          client_token_sealed?: string | null
          close_reason?: string | null
          close_state?: string
          closed_at?: string | null
          created_at?: string
          duration_minutes: number
          ends_at: string
          id?: string
          last_error?: string | null
          lease_token?: string | null
          lease_until?: string | null
          mentor_id?: string | null
          mentor_joined_at?: string | null
          mentor_participant_id?: string | null
          mentor_token_sealed?: string | null
          next_attempt_at?: string
          provider_meeting_id?: string | null
          provision_state?: string
          starts_at: string
          status?: string
          time_zone: string
          tokens_issued_at?: string | null
          updated_at?: string
        }
        Update: {
          attempts?: number
          booking_id?: string | null
          business_id?: string | null
          client_id?: string | null
          client_joined_at?: string | null
          client_participant_id?: string | null
          client_token_sealed?: string | null
          close_reason?: string | null
          close_state?: string
          closed_at?: string | null
          created_at?: string
          duration_minutes?: number
          ends_at?: string
          id?: string
          last_error?: string | null
          lease_token?: string | null
          lease_until?: string | null
          mentor_id?: string | null
          mentor_joined_at?: string | null
          mentor_participant_id?: string | null
          mentor_token_sealed?: string | null
          next_attempt_at?: string
          provider_meeting_id?: string | null
          provision_state?: string
          starts_at?: string
          status?: string
          time_zone?: string
          tokens_issued_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "mentoring_sessions_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mentoring_sessions_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mentoring_sessions_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mentoring_sessions_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mentoring_sessions_mentor_id_fkey"
            columns: ["mentor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mentoring_sessions_mentor_id_fkey"
            columns: ["mentor_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      mentoring_video_pilot: {
        Row: {
          business_id: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
        }
        Update: {
          business_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mentoring_video_pilot_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "business_profiles"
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
      message_blog_mentions: {
        Row: {
          article_id: string
          author_id: string
          created_at: string
          message_id: string
        }
        ComputedFields: never
        Insert: {
          article_id: string
          author_id: string
          created_at?: string
          message_id: string
        }
        Update: {
          article_id?: string
          author_id?: string
          created_at?: string
          message_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_blog_mentions_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "blog_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_blog_mentions_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_blog_mentions_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_blog_mentions_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      message_mentions: {
        Row: {
          author_id: string
          created_at: string
          mentioned_user_id: string
          message_id: string
        }
        ComputedFields: never
        Insert: {
          author_id: string
          created_at?: string
          mentioned_user_id: string
          message_id: string
        }
        Update: {
          author_id?: string
          created_at?: string
          mentioned_user_id?: string
          message_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_mentions_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_mentions_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_mentions_mentioned_user_id_fkey"
            columns: ["mentioned_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_mentions_mentioned_user_id_fkey"
            columns: ["mentioned_user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_mentions_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      message_reactions: {
        Row: {
          created_at: string
          emoji: string
          message_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          emoji: string
          message_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          emoji?: string
          message_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_reactions_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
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
          sequence: number | null
          text: string | null
          text_search: unknown
          topic_id: string | null
          type: string | null
          user_id: string | null
        }
        ComputedFields: never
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
          sequence?: number | null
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
          sequence?: number | null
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
        ComputedFields: never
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
        ComputedFields: never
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
      notification_preferences: {
        Row: {
          email_enabled: boolean
          muted_categories: string[]
          push_enabled: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          email_enabled?: boolean
          muted_categories?: string[]
          push_enabled?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          email_enabled?: boolean
          muted_categories?: string[]
          push_enabled?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      notification_translations: {
        Row: {
          field: string
          lang: string
          pattern: string
          position: number
          template: string
          type: string
        }
        ComputedFields: never
        Insert: {
          field: string
          lang: string
          pattern: string
          position: number
          template: string
          type: string
        }
        Update: {
          field?: string
          lang?: string
          pattern?: string
          position?: number
          template?: string
          type?: string
        }
        Relationships: []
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
        ComputedFields: never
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
      official_sources: {
        Row: {
          authority: string
          country_code: string
          created_at: string
          id: string
          is_active: boolean
          language: string
          notes: string | null
          source_url: string
          title: string
          topic: string
          updated_at: string
          verified_at: string | null
          verified_by: string | null
        }
        ComputedFields: never
        Insert: {
          authority: string
          country_code: string
          created_at?: string
          id?: string
          is_active?: boolean
          language?: string
          notes?: string | null
          source_url: string
          title: string
          topic: string
          updated_at?: string
          verified_at?: string | null
          verified_by?: string | null
        }
        Update: {
          authority?: string
          country_code?: string
          created_at?: string
          id?: string
          is_active?: boolean
          language?: string
          notes?: string | null
          source_url?: string
          title?: string
          topic?: string
          updated_at?: string
          verified_at?: string | null
          verified_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "official_sources_verified_by_fkey"
            columns: ["verified_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "official_sources_verified_by_fkey"
            columns: ["verified_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      ops_ads_currency_backup_20261106: {
        Row: {
          old_currency: string
          row_key: string
          saved_at: string
          tbl: string
        }
        ComputedFields: never
        Insert: {
          old_currency: string
          row_key: string
          saved_at?: string
          tbl: string
        }
        Update: {
          old_currency?: string
          row_key?: string
          saved_at?: string
          tbl?: string
        }
        Relationships: []
      }
      ops_business_card_rollback_20261106170300: {
        Row: {
          definition: NonNullable<Json>
          saved_at: string
          signature: string
        }
        ComputedFields: never
        Insert: {
          definition: NonNullable<Json>
          saved_at?: string
          signature: string
        }
        Update: {
          definition?: NonNullable<Json>
          saved_at?: string
          signature?: string
        }
        Relationships: []
      }
      ops_catalogue_backup_20261101: {
        Row: {
          currency: string
          id: string
          kind: string
          price: number
          saved_at: string
        }
        ComputedFields: never
        Insert: {
          currency: string
          id: string
          kind: string
          price: number
          saved_at?: string
        }
        Update: {
          currency?: string
          id?: string
          kind?: string
          price?: number
          saved_at?: string
        }
        Relationships: []
      }
      ops_usd_listings_backup_20261106: {
        Row: {
          old_currency: string
          row_key: string
          saved_at: string
          tbl: string
        }
        ComputedFields: never
        Insert: {
          old_currency: string
          row_key: string
          saved_at?: string
          tbl: string
        }
        Update: {
          old_currency?: string
          row_key?: string
          saved_at?: string
          tbl?: string
        }
        Relationships: []
      }
      organization_audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          actor_kind: string
          created_at: string
          id: number
          metadata: NonNullable<Json>
          organization_id: string | null
          target_id: string | null
          target_type: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          actor_kind: string
          created_at?: string
          id?: never
          metadata?: NonNullable<Json>
          organization_id?: string | null
          target_id?: string | null
          target_type: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_kind?: string
          created_at?: string
          id?: never
          metadata?: NonNullable<Json>
          organization_id?: string | null
          target_id?: string | null
          target_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_audit_logs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_creation_locations: {
        Row: {
          accuracy_m: number | null
          latitude: number
          located_at: string | null
          longitude: number
          network_city: string | null
          network_country: string | null
          organization_id: string
          recorded_at: string
          recorded_by: string | null
        }
        ComputedFields: never
        Insert: {
          accuracy_m?: number | null
          latitude: number
          located_at?: string | null
          longitude: number
          network_city?: string | null
          network_country?: string | null
          organization_id: string
          recorded_at?: string
          recorded_by?: string | null
        }
        Update: {
          accuracy_m?: number | null
          latitude?: number
          located_at?: string | null
          longitude?: number
          network_city?: string | null
          network_country?: string | null
          organization_id?: string
          recorded_at?: string
          recorded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organization_creation_locations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_followers: {
        Row: {
          created_at: string
          organization_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          organization_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          organization_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_followers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_invitations: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          invited_by: string
          invitee_email: string | null
          invitee_user_id: string | null
          organization_id: string
          responded_at: string | null
          role: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at?: string
          id?: string
          invited_by: string
          invitee_email?: string | null
          invitee_user_id?: string | null
          organization_id: string
          responded_at?: string | null
          role: string
          status?: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          invited_by?: string
          invitee_email?: string | null
          invitee_user_id?: string | null
          organization_id?: string
          responded_at?: string | null
          role?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_invitations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_members: {
        Row: {
          added_by: string | null
          created_at: string
          organization_id: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          added_by?: string | null
          created_at?: string
          organization_id: string
          role: string
          user_id: string
        }
        Update: {
          added_by?: string | null
          created_at?: string
          organization_id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_plans: {
        Row: {
          active_until: string | null
          organization_id: string
          paid_until: string | null
          plan_code: string | null
          trial_ends_at: string | null
          trial_plan_code: string | null
          trial_started_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active_until?: never
          organization_id: string
          paid_until?: string | null
          plan_code?: string | null
          trial_ends_at?: string | null
          trial_plan_code?: string | null
          trial_started_at?: string | null
          updated_at?: string
        }
        Update: {
          active_until?: never
          organization_id?: string
          paid_until?: string | null
          plan_code?: string | null
          trial_ends_at?: string | null
          trial_plan_code?: string | null
          trial_started_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_plans_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_plans_plan_code_fkey"
            columns: ["plan_code"]
            isOneToOne: false
            referencedRelation: "business_plans"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "organization_plans_trial_plan_code_fkey"
            columns: ["trial_plan_code"]
            isOneToOne: false
            referencedRelation: "business_plans"
            referencedColumns: ["code"]
          },
        ]
      }
      organization_relocation_cases: {
        Row: {
          budget_amount: number | null
          budget_currency: string | null
          closed_at: string | null
          created_at: string
          created_by: string | null
          destination_city: string | null
          destination_country: string | null
          employee_name: string
          employee_user_id: string | null
          id: string
          invited_at: string | null
          link_status: string
          linked_at: string | null
          notes: string | null
          organization_id: string
          origin_country: string | null
          role_title: string | null
          stage: string
          status: string
          target_date: string | null
          updated_at: string
          business_relocation_employee_progress: Json | null
          business_relocation_linked_plan: Json | null
        }
        ComputedFields:
          | "business_relocation_employee_progress"
          | "business_relocation_linked_plan"
        Insert: {
          budget_amount?: number | null
          budget_currency?: string | null
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          destination_city?: string | null
          destination_country?: string | null
          employee_name: string
          employee_user_id?: string | null
          id?: string
          invited_at?: string | null
          link_status?: string
          linked_at?: string | null
          notes?: string | null
          organization_id: string
          origin_country?: string | null
          role_title?: string | null
          stage?: string
          status?: string
          target_date?: string | null
          updated_at?: string
        }
        Update: {
          budget_amount?: number | null
          budget_currency?: string | null
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          destination_city?: string | null
          destination_country?: string | null
          employee_name?: string
          employee_user_id?: string | null
          id?: string
          invited_at?: string | null
          link_status?: string
          linked_at?: string | null
          notes?: string | null
          organization_id?: string
          origin_country?: string | null
          role_title?: string | null
          stage?: string
          status?: string
          target_date?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_relocation_cases_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_relocation_events: {
        Row: {
          actor_id: string | null
          actor_kind: string
          case_id: string
          created_at: string
          from_value: string | null
          id: number
          kind: string
          note: string | null
          organization_id: string
          to_value: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          actor_kind: string
          case_id: string
          created_at?: string
          from_value?: string | null
          id?: never
          kind: string
          note?: string | null
          organization_id: string
          to_value?: string | null
        }
        Update: {
          actor_id?: string | null
          actor_kind?: string
          case_id?: string
          created_at?: string
          from_value?: string | null
          id?: never
          kind?: string
          note?: string | null
          organization_id?: string
          to_value?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organization_relocation_events_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "organization_relocation_cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_relocation_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_relocation_tasks: {
        Row: {
          assignee_user_id: string | null
          case_id: string
          completed_at: string | null
          created_at: string
          created_by: string | null
          due_date: string | null
          id: string
          organization_id: string
          sort_order: number
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assignee_user_id?: string | null
          case_id: string
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          due_date?: string | null
          id?: string
          organization_id: string
          sort_order?: number
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          assignee_user_id?: string | null
          case_id?: string
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          due_date?: string | null
          id?: string
          organization_id?: string
          sort_order?: number
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_relocation_tasks_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "organization_relocation_cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_relocation_tasks_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_tax_ids: {
        Row: {
          country_code: string
          organization_id: string
          tax_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          country_code: string
          organization_id: string
          tax_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          country_code?: string
          organization_id?: string
          tax_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organization_tax_ids_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_verifications: {
        Row: {
          country_code: string
          created_at: string
          id: string
          legal_name: string
          organization_id: string
          registration_number: string | null
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          submitted_by: string
          website_url: string | null
        }
        ComputedFields: never
        Insert: {
          country_code: string
          created_at?: string
          id?: string
          legal_name: string
          organization_id: string
          registration_number?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          submitted_by: string
          website_url?: string | null
        }
        Update: {
          country_code?: string
          created_at?: string
          id?: string
          legal_name?: string
          organization_id?: string
          registration_number?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          submitted_by?: string
          website_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organization_verifications_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          business_page_id: string | null
          city: string | null
          companions_count: number
          country_code: string
          cover_url: string | null
          created_at: string
          created_by: string
          description: string | null
          id: string
          industry: string | null
          legal_name: string
          logo_url: string | null
          name: string
          org_type: string
          size_band: string | null
          status: string
          updated_at: string
          verification_status: string
          website_url: string | null
        }
        ComputedFields: never
        Insert: {
          business_page_id?: string | null
          city?: string | null
          companions_count?: number
          country_code: string
          cover_url?: string | null
          created_at?: string
          created_by: string
          description?: string | null
          id?: string
          industry?: string | null
          legal_name: string
          logo_url?: string | null
          name: string
          org_type: string
          size_band?: string | null
          status?: string
          updated_at?: string
          verification_status?: string
          website_url?: string | null
        }
        Update: {
          business_page_id?: string | null
          city?: string | null
          companions_count?: number
          country_code?: string
          cover_url?: string | null
          created_at?: string
          created_by?: string
          description?: string | null
          id?: string
          industry?: string | null
          legal_name?: string
          logo_url?: string | null
          name?: string
          org_type?: string
          size_band?: string | null
          status?: string
          updated_at?: string
          verification_status?: string
          website_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organizations_business_page_id_fkey"
            columns: ["business_page_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      panfilo_ai_runs: {
        Row: {
          agent_name: string
          case_id: string | null
          cost_estimate_usd: number | null
          created_at: string
          id: string
          input_tokens: number | null
          latency_ms: number | null
          model_name: string | null
          output_tokens: number | null
          prompt_version: string | null
          requires_human_review: boolean
          schema_validation_ok: boolean | null
          status: string
          tenant_id: string
          thread_id: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          agent_name: string
          case_id?: string | null
          cost_estimate_usd?: number | null
          created_at?: string
          id?: string
          input_tokens?: number | null
          latency_ms?: number | null
          model_name?: string | null
          output_tokens?: number | null
          prompt_version?: string | null
          requires_human_review?: boolean
          schema_validation_ok?: boolean | null
          status: string
          tenant_id: string
          thread_id: string
          user_id?: string | null
        }
        Update: {
          agent_name?: string
          case_id?: string | null
          cost_estimate_usd?: number | null
          created_at?: string
          id?: string
          input_tokens?: number | null
          latency_ms?: number | null
          model_name?: string | null
          output_tokens?: number | null
          prompt_version?: string | null
          requires_human_review?: boolean
          schema_validation_ok?: boolean | null
          status?: string
          tenant_id?: string
          thread_id?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "panfilo_ai_runs_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "panfilo_cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "panfilo_ai_runs_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "panfilo_tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      panfilo_approvals: {
        Row: {
          case_id: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          id: string
          payload_redacted: NonNullable<Json>
          requested_by: string | null
          status: string
          summary: string
          tenant_id: string
          tool_name: string
        }
        ComputedFields: never
        Insert: {
          case_id: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          payload_redacted?: NonNullable<Json>
          requested_by?: string | null
          status?: string
          summary: string
          tenant_id: string
          tool_name: string
        }
        Update: {
          case_id?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          payload_redacted?: NonNullable<Json>
          requested_by?: string | null
          status?: string
          summary?: string
          tenant_id?: string
          tool_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "panfilo_approvals_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "panfilo_cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "panfilo_approvals_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "panfilo_tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      panfilo_audit_logs: {
        Row: {
          actor_user_id: string | null
          agent_name: string | null
          approval_id: string | null
          case_id: string | null
          cost_estimate_usd: number | null
          created_at: string
          id: string
          input_summary: NonNullable<Json>
          model_name: string | null
          output_summary: NonNullable<Json>
          result: string | null
          tenant_id: string
          tool_name: string | null
          trace_id: string | null
        }
        ComputedFields: never
        Insert: {
          actor_user_id?: string | null
          agent_name?: string | null
          approval_id?: string | null
          case_id?: string | null
          cost_estimate_usd?: number | null
          created_at?: string
          id?: string
          input_summary?: NonNullable<Json>
          model_name?: string | null
          output_summary?: NonNullable<Json>
          result?: string | null
          tenant_id: string
          tool_name?: string | null
          trace_id?: string | null
        }
        Update: {
          actor_user_id?: string | null
          agent_name?: string | null
          approval_id?: string | null
          case_id?: string | null
          cost_estimate_usd?: number | null
          created_at?: string
          id?: string
          input_summary?: NonNullable<Json>
          model_name?: string | null
          output_summary?: NonNullable<Json>
          result?: string | null
          tenant_id?: string
          tool_name?: string | null
          trace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "panfilo_audit_logs_approval_id_fkey"
            columns: ["approval_id"]
            isOneToOne: false
            referencedRelation: "panfilo_approvals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "panfilo_audit_logs_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "panfilo_tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      panfilo_case_checklist_items: {
        Row: {
          case_id: string
          code: string
          created_at: string
          due_at: string | null
          id: string
          label: string
          sort_order: number
          status: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          case_id: string
          code: string
          created_at?: string
          due_at?: string | null
          id?: string
          label: string
          sort_order?: number
          status?: string
          tenant_id: string
        }
        Update: {
          case_id?: string
          code?: string
          created_at?: string
          due_at?: string | null
          id?: string
          label?: string
          sort_order?: number
          status?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "panfilo_case_checklist_items_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "panfilo_cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "panfilo_case_checklist_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "panfilo_tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      panfilo_case_events: {
        Row: {
          actor_id: string | null
          actor_kind: string
          created_at: string
          event: string
          facts: Json | null
          id: number
          quote_id: string | null
          recipient_id: string | null
          request_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          actor_kind: string
          created_at?: string
          event: string
          facts?: Json | null
          id?: never
          quote_id?: string | null
          recipient_id?: string | null
          request_id: string
        }
        Update: {
          actor_id?: string | null
          actor_kind?: string
          created_at?: string
          event?: string
          facts?: Json | null
          id?: never
          quote_id?: string | null
          recipient_id?: string | null
          request_id?: string
        }
        Relationships: []
      }
      panfilo_cases: {
        Row: {
          assignee_user_id: string | null
          case_type: string
          client_user_id: string | null
          created_at: string
          destination_country: string | null
          id: string
          journey_profile_id: string | null
          nationality: string | null
          status: string
          tenant_id: string
          title: string | null
          updated_at: string
          visa_category: string | null
        }
        ComputedFields: never
        Insert: {
          assignee_user_id?: string | null
          case_type: string
          client_user_id?: string | null
          created_at?: string
          destination_country?: string | null
          id?: string
          journey_profile_id?: string | null
          nationality?: string | null
          status?: string
          tenant_id: string
          title?: string | null
          updated_at?: string
          visa_category?: string | null
        }
        Update: {
          assignee_user_id?: string | null
          case_type?: string
          client_user_id?: string | null
          created_at?: string
          destination_country?: string | null
          id?: string
          journey_profile_id?: string | null
          nationality?: string | null
          status?: string
          tenant_id?: string
          title?: string | null
          updated_at?: string
          visa_category?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "panfilo_cases_journey_profile_id_fkey"
            columns: ["journey_profile_id"]
            isOneToOne: false
            referencedRelation: "journey_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "panfilo_cases_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "panfilo_tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      panfilo_documents: {
        Row: {
          case_id: string
          confidence: string | null
          created_at: string
          document_type: string | null
          extraction: NonNullable<Json>
          human_reviewed_at: string | null
          human_reviewed_by: string | null
          id: string
          mime_measured: string | null
          ocr_text_ref: string | null
          r2_bucket: string
          r2_key: string
          sha256: string
          status: string
          tenant_id: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          case_id: string
          confidence?: string | null
          created_at?: string
          document_type?: string | null
          extraction?: NonNullable<Json>
          human_reviewed_at?: string | null
          human_reviewed_by?: string | null
          id?: string
          mime_measured?: string | null
          ocr_text_ref?: string | null
          r2_bucket: string
          r2_key: string
          sha256: string
          status?: string
          tenant_id: string
          uploaded_by?: string | null
        }
        Update: {
          case_id?: string
          confidence?: string | null
          created_at?: string
          document_type?: string | null
          extraction?: NonNullable<Json>
          human_reviewed_at?: string | null
          human_reviewed_by?: string | null
          id?: string
          mime_measured?: string | null
          ocr_text_ref?: string | null
          r2_bucket?: string
          r2_key?: string
          sha256?: string
          status?: string
          tenant_id?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "panfilo_documents_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "panfilo_cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "panfilo_documents_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "panfilo_tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      panfilo_member_blocks: {
        Row: {
          business_id: string
          created_at: string
          member_id: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          member_id: string
        }
        Update: {
          business_id?: string
          created_at?: string
          member_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "panfilo_member_blocks_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "panfilo_member_blocks_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "panfilo_member_blocks_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      panfilo_mode_events: {
        Row: {
          action: string
          actor_id: string | null
          actor_kind: string
          after: Json | null
          before: Json | null
          business_id: string
          created_at: string
          id: number
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          actor_kind: string
          after?: Json | null
          before?: Json | null
          business_id: string
          created_at?: string
          id?: never
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_kind?: string
          after?: Json | null
          before?: Json | null
          business_id?: string
          created_at?: string
          id?: never
        }
        Relationships: []
      }
      panfilo_mode_settings: {
        Row: {
          accepts_consultations: boolean
          accepts_document_reviews: boolean
          business_id: string
          enabled: boolean
          paused_through: string | null
          updated_at: string
          updated_by: string | null
          weekly_capacity: number
        }
        ComputedFields: never
        Insert: {
          accepts_consultations?: boolean
          accepts_document_reviews?: boolean
          business_id: string
          enabled?: boolean
          paused_through?: string | null
          updated_at?: string
          updated_by?: string | null
          weekly_capacity?: number
        }
        Update: {
          accepts_consultations?: boolean
          accepts_document_reviews?: boolean
          business_id?: string
          enabled?: boolean
          paused_through?: string | null
          updated_at?: string
          updated_by?: string | null
          weekly_capacity?: number
        }
        Relationships: [
          {
            foreignKeyName: "panfilo_mode_settings_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      panfilo_pilot: {
        Row: {
          added_at: string
          business_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          business_id: string
        }
        Update: {
          added_at?: string
          business_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "panfilo_pilot_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: true
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      panfilo_quotes: {
        Row: {
          booking_id: string | null
          business_id: string
          created_at: string
          currency: string | null
          duration_minutes: number
          id: string
          mode: string
          note: string | null
          panfilo_may_book: boolean
          price: number
          price_includes_taxes: boolean
          proposed_times: string[]
          recipient_id: string
          status: string
          time_zone: string
          turnaround_unit: string | null
          turnaround_value: number | null
          valid_until: string
          validity_hours: number
          version: number
        }
        ComputedFields: never
        Insert: {
          booking_id?: string | null
          business_id: string
          created_at?: string
          currency?: string | null
          duration_minutes: number
          id?: string
          mode: string
          note?: string | null
          panfilo_may_book: boolean
          price: number
          price_includes_taxes: boolean
          proposed_times: string[]
          recipient_id: string
          status?: string
          time_zone: string
          turnaround_unit?: string | null
          turnaround_value?: number | null
          valid_until: string
          validity_hours: number
          version: number
        }
        Update: {
          booking_id?: string | null
          business_id?: string
          created_at?: string
          currency?: string | null
          duration_minutes?: number
          id?: string
          mode?: string
          note?: string | null
          panfilo_may_book?: boolean
          price?: number
          price_includes_taxes?: boolean
          proposed_times?: string[]
          recipient_id?: string
          status?: string
          time_zone?: string
          turnaround_unit?: string | null
          turnaround_value?: number | null
          valid_until?: string
          validity_hours?: number
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "panfilo_quotes_currency_fkey"
            columns: ["currency"]
            isOneToOne: false
            referencedRelation: "financial_currencies"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "panfilo_quotes_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "panfilo_request_recipients"
            referencedColumns: ["id"]
          },
        ]
      }
      panfilo_regulatory_embeddings: {
        Row: {
          created_at: string
          embedding: string
          model: string
          section_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          embedding: string
          model: string
          section_id: string
        }
        Update: {
          created_at?: string
          embedding?: string
          model?: string
          section_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "panfilo_regulatory_embeddings_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: true
            referencedRelation: "panfilo_regulatory_sections"
            referencedColumns: ["id"]
          },
        ]
      }
      panfilo_regulatory_sections: {
        Row: {
          body_hash: string
          body_text: string
          created_at: string
          heading: string | null
          id: string
          section_anchor: string | null
          version_id: string
        }
        ComputedFields: never
        Insert: {
          body_hash: string
          body_text: string
          created_at?: string
          heading?: string | null
          id?: string
          section_anchor?: string | null
          version_id: string
        }
        Update: {
          body_hash?: string
          body_text?: string
          created_at?: string
          heading?: string | null
          id?: string
          section_anchor?: string | null
          version_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "panfilo_regulatory_sections_version_id_fkey"
            columns: ["version_id"]
            isOneToOne: false
            referencedRelation: "panfilo_regulatory_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      panfilo_regulatory_sources: {
        Row: {
          authority: string
          country: string
          created_at: string
          id: string
          language: string
          norm_type: string
          official_url: string
        }
        ComputedFields: never
        Insert: {
          authority: string
          country: string
          created_at?: string
          id?: string
          language?: string
          norm_type: string
          official_url: string
        }
        Update: {
          authority?: string
          country?: string
          created_at?: string
          id?: string
          language?: string
          norm_type?: string
          official_url?: string
        }
        Relationships: []
      }
      panfilo_regulatory_versions: {
        Row: {
          content_sha256: string
          created_at: string
          effective_from: string | null
          effective_to: string | null
          id: string
          reviewed_at: string | null
          reviewed_by: string | null
          source_id: string
          status: string
          version_label: string
        }
        ComputedFields: never
        Insert: {
          content_sha256: string
          created_at?: string
          effective_from?: string | null
          effective_to?: string | null
          id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          source_id: string
          status?: string
          version_label: string
        }
        Update: {
          content_sha256?: string
          created_at?: string
          effective_from?: string | null
          effective_to?: string | null
          id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          source_id?: string
          status?: string
          version_label?: string
        }
        Relationships: [
          {
            foreignKeyName: "panfilo_regulatory_versions_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "panfilo_regulatory_sources"
            referencedColumns: ["id"]
          },
        ]
      }
      panfilo_request_documents: {
        Row: {
          attached_at: string
          document_id: string
          request_id: string
          title: string
        }
        ComputedFields: never
        Insert: {
          attached_at?: string
          document_id: string
          request_id: string
          title: string
        }
        Update: {
          attached_at?: string
          document_id?: string
          request_id?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "panfilo_request_documents_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "journey_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "panfilo_request_documents_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "panfilo_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      panfilo_request_recipients: {
        Row: {
          adj_answer: string | null
          adj_other_times: boolean | null
          adj_requested_at: string | null
          adj_target_minutes: number | null
          adj_target_price: number | null
          answer_due_at: string
          answered_at: string | null
          business_id: string
          closed_at: string | null
          created_at: string
          decline_reason: string | null
          id: string
          member_id: string
          owner_id: string | null
          rank: number
          reasons: string[]
          request_id: string
          seen_at: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          adj_answer?: string | null
          adj_other_times?: boolean | null
          adj_requested_at?: string | null
          adj_target_minutes?: number | null
          adj_target_price?: number | null
          answer_due_at: string
          answered_at?: string | null
          business_id: string
          closed_at?: string | null
          created_at?: string
          decline_reason?: string | null
          id?: string
          member_id: string
          owner_id?: string | null
          rank: number
          reasons?: string[]
          request_id: string
          seen_at?: string | null
          status?: string
        }
        Update: {
          adj_answer?: string | null
          adj_other_times?: boolean | null
          adj_requested_at?: string | null
          adj_target_minutes?: number | null
          adj_target_price?: number | null
          answer_due_at?: string
          answered_at?: string | null
          business_id?: string
          closed_at?: string | null
          created_at?: string
          decline_reason?: string | null
          id?: string
          member_id?: string
          owner_id?: string | null
          rank?: number
          reasons?: string[]
          request_id?: string
          seen_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "panfilo_request_recipients_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "panfilo_request_recipients_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "panfilo_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      panfilo_request_texts: {
        Row: {
          brief: string
          created_at: string
          language: string
          request_id: string
          title: string
        }
        ComputedFields: never
        Insert: {
          brief: string
          created_at?: string
          language: string
          request_id: string
          title: string
        }
        Update: {
          brief?: string
          created_at?: string
          language?: string
          request_id?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "panfilo_request_texts_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "panfilo_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      panfilo_requests: {
        Row: {
          brief: string | null
          case_type: string
          client_key: string
          closed_at: string | null
          consent: NonNullable<Json>
          country_code: string
          created_at: string
          expires_at: string
          help_kind: string
          id: string
          language: string
          member_id: string
          mode_wanted: string
          redacted_at: string | null
          ref: string
          sensitive: boolean
          status: string
          strategy: string
          time_window: string
          title: string | null
        }
        ComputedFields: never
        Insert: {
          brief?: string | null
          case_type: string
          client_key: string
          closed_at?: string | null
          consent: NonNullable<Json>
          country_code: string
          created_at?: string
          expires_at: string
          help_kind: string
          id?: string
          language: string
          member_id: string
          mode_wanted: string
          redacted_at?: string | null
          ref: string
          sensitive?: boolean
          status?: string
          strategy: string
          time_window: string
          title?: string | null
        }
        Update: {
          brief?: string | null
          case_type?: string
          client_key?: string
          closed_at?: string | null
          consent?: NonNullable<Json>
          country_code?: string
          created_at?: string
          expires_at?: string
          help_kind?: string
          id?: string
          language?: string
          member_id?: string
          mode_wanted?: string
          redacted_at?: string | null
          ref?: string
          sensitive?: boolean
          status?: string
          strategy?: string
          time_window?: string
          title?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "panfilo_requests_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "panfilo_requests_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      panfilo_rollback_20261030: {
        Row: {
          definition: NonNullable<Json>
          saved_at: string
          signature: string
        }
        ComputedFields: never
        Insert: {
          definition: NonNullable<Json>
          saved_at?: string
          signature: string
        }
        Update: {
          definition?: NonNullable<Json>
          saved_at?: string
          signature?: string
        }
        Relationships: []
      }
      panfilo_rollback_20261030105000: {
        Row: {
          definition: NonNullable<Json>
          saved_at: string
          signature: string
        }
        ComputedFields: never
        Insert: {
          definition: NonNullable<Json>
          saved_at?: string
          signature: string
        }
        Update: {
          definition?: NonNullable<Json>
          saved_at?: string
          signature?: string
        }
        Relationships: []
      }
      panfilo_rollback_20261031100000: {
        Row: {
          definition: NonNullable<Json>
          saved_at: string
          signature: string
        }
        ComputedFields: never
        Insert: {
          definition: NonNullable<Json>
          saved_at?: string
          signature: string
        }
        Update: {
          definition?: NonNullable<Json>
          saved_at?: string
          signature?: string
        }
        Relationships: []
      }
      panfilo_tasks: {
        Row: {
          assignee_user_id: string | null
          case_id: string
          created_at: string
          due_at: string | null
          id: string
          status: string
          tenant_id: string
          title: string
        }
        ComputedFields: never
        Insert: {
          assignee_user_id?: string | null
          case_id: string
          created_at?: string
          due_at?: string | null
          id?: string
          status?: string
          tenant_id: string
          title: string
        }
        Update: {
          assignee_user_id?: string | null
          case_id?: string
          created_at?: string
          due_at?: string | null
          id?: string
          status?: string
          tenant_id?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "panfilo_tasks_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "panfilo_cases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "panfilo_tasks_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "panfilo_tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      panfilo_tenant_members: {
        Row: {
          created_at: string
          role: string
          tenant_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          role: string
          tenant_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          role?: string
          tenant_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "panfilo_tenant_members_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "panfilo_tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      panfilo_tenants: {
        Row: {
          created_at: string
          id: string
          kind: string
          name: string
          organization_id: string | null
          slug: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          name: string
          organization_id?: string | null
          slug: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          name?: string
          organization_id?: string | null
          slug?: string
        }
        Relationships: [
          {
            foreignKeyName: "panfilo_tenants_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      partner_offers: {
        Row: {
          approved_at: string | null
          category: string
          country_codes: string[]
          created_at: string
          created_by: string | null
          currency: string | null
          description: string
          destination_url: string | null
          discount_text: string | null
          expires_at: string | null
          id: string
          image_url: string | null
          name: string
          organization_id: string
          price_cents: number | null
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          submitted_at: string | null
          updated_at: string
          partner_offer_json: Json | null
        }
        ComputedFields: "partner_offer_json"
        Insert: {
          approved_at?: string | null
          category: string
          country_codes?: string[]
          created_at?: string
          created_by?: string | null
          currency?: string | null
          description: string
          destination_url?: string | null
          discount_text?: string | null
          expires_at?: string | null
          id?: string
          image_url?: string | null
          name: string
          organization_id: string
          price_cents?: number | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          submitted_at?: string | null
          updated_at?: string
        }
        Update: {
          approved_at?: string | null
          category?: string
          country_codes?: string[]
          created_at?: string
          created_by?: string | null
          currency?: string | null
          description?: string
          destination_url?: string | null
          discount_text?: string | null
          expires_at?: string | null
          id?: string
          image_url?: string | null
          name?: string
          organization_id?: string
          price_cents?: number | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          submitted_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "partner_offers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "partner_profiles"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      partner_profiles: {
        Row: {
          category: string
          commercial_model: string
          country_codes: string[]
          created_at: string
          offering_name: string
          organization_id: string
          partner_type: string
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          submitted_at: string
          submitted_by: string | null
          updated_at: string
          website_url: string | null
        }
        ComputedFields: never
        Insert: {
          category: string
          commercial_model: string
          country_codes: string[]
          created_at?: string
          offering_name: string
          organization_id: string
          partner_type: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          submitted_at?: string
          submitted_by?: string | null
          updated_at?: string
          website_url?: string | null
        }
        Update: {
          category?: string
          commercial_model?: string
          country_codes?: string[]
          created_at?: string
          offering_name?: string
          organization_id?: string
          partner_type?: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          submitted_at?: string
          submitted_by?: string | null
          updated_at?: string
          website_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "partner_profiles_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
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
          publisher_country_id: string | null
          publisher_topics: string[]
          target_id: string
          topics: string[]
          youtube_author: string | null
          youtube_fetch_attempts: number
          youtube_fetched_at: string | null
          youtube_title: string | null
        }
        ComputedFields: never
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
          publisher_country_id?: string | null
          publisher_topics?: string[]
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
          publisher_country_id?: string | null
          publisher_topics?: string[]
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
          {
            foreignKeyName: "path_content_tags_publisher_country_id_fkey"
            columns: ["publisher_country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
        ]
      }
      path_country_codes: {
        Row: {
          country_id: string
          iso2: string
        }
        ComputedFields: never
        Insert: {
          country_id: string
          iso2: string
        }
        Update: {
          country_id?: string
          iso2?: string
        }
        Relationships: [
          {
            foreignKeyName: "path_country_codes_country_id_fkey"
            columns: ["country_id"]
            isOneToOne: true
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
          metadata: NonNullable<Json>
          origin_country_id: string | null
          slug: string
          status: string
          title_en: string
          title_pt: string
          topics: string[]
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description_en?: string | null
          description_pt?: string | null
          destination_city?: string | null
          destination_country_id?: string | null
          icon?: string | null
          id?: string
          industry?: string | null
          metadata?: NonNullable<Json>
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
          metadata?: NonNullable<Json>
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
          coverage_thresholds: NonNullable<Json>
          id: boolean
          max_events_per_batch: number
          max_watch_seconds: number
          path_suggestions_enabled: boolean
          paths_enabled: boolean
          ranking: NonNullable<Json>
          related_videos_enabled: boolean
          rollout_percent: number
          scoring: NonNullable<Json>
          staff_always_enabled: boolean
          thresholds: NonNullable<Json>
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          contextual_paths_enabled?: boolean
          coverage_thresholds?: NonNullable<Json>
          id?: boolean
          max_events_per_batch?: number
          max_watch_seconds?: number
          path_suggestions_enabled?: boolean
          paths_enabled?: boolean
          ranking?: NonNullable<Json>
          related_videos_enabled?: boolean
          rollout_percent?: number
          scoring?: NonNullable<Json>
          staff_always_enabled?: boolean
          thresholds?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          contextual_paths_enabled?: boolean
          coverage_thresholds?: NonNullable<Json>
          id?: boolean
          max_events_per_batch?: number
          max_watch_seconds?: number
          path_suggestions_enabled?: boolean
          paths_enabled?: boolean
          ranking?: NonNullable<Json>
          related_videos_enabled?: boolean
          rollout_percent?: number
          scoring?: NonNullable<Json>
          staff_always_enabled?: boolean
          thresholds?: NonNullable<Json>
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
        ComputedFields: never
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
        ComputedFields: never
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
          organization_id: string | null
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
          snapshot: NonNullable<Json>
          status: string
          user_id: string | null
          payment_fulfill_service_booking: undefined | null
        }
        ComputedFields: "payment_fulfill_service_booking"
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
          organization_id?: string | null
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
          snapshot?: NonNullable<Json>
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
          organization_id?: string | null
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
          snapshot?: NonNullable<Json>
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
        ComputedFields: never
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
          subject: NonNullable<Json>
          type: string
        }
        ComputedFields: never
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
          subject?: NonNullable<Json>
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
          subject?: NonNullable<Json>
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
        ComputedFields: never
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
      payment_references: {
        Row: {
          created_at: string
          full_name: string | null
          reference: string
          source: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          full_name?: string | null
          reference: string
          source: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          full_name?: string | null
          reference?: string
          source?: string
          user_id?: string | null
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
      pin_map_avatars: {
        Row: {
          color: string
          geom: unknown
          icon: string
          latitude: number
          longitude: number
          placed: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          color?: string
          geom?: never
          icon?: string
          latitude?: number
          longitude?: number
          placed?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          color?: string
          geom?: never
          icon?: string
          latitude?: number
          longitude?: number
          placed?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pin_map_avatars_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pin_map_avatars_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_rollback_20261106170000: {
        Row: {
          definition: NonNullable<Json>
          saved_at: string
          signature: string
        }
        ComputedFields: never
        Insert: {
          definition: NonNullable<Json>
          saved_at?: string
          signature: string
        }
        Update: {
          definition?: NonNullable<Json>
          saved_at?: string
          signature?: string
        }
        Relationships: []
      }
      platform_rollback_20261106180000: {
        Row: {
          definition: NonNullable<Json>
          saved_at: string
          signature: string
        }
        ComputedFields: never
        Insert: {
          definition: NonNullable<Json>
          saved_at?: string
          signature: string
        }
        Update: {
          definition?: NonNullable<Json>
          saved_at?: string
          signature?: string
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
        ComputedFields: never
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
        ComputedFields: never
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
          jsonb_value: Json | null
          key: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          bool_value?: boolean
          jsonb_value?: Json | null
          key: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          bool_value?: boolean
          jsonb_value?: Json | null
          key?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      platform_sso_grants: {
        Row: {
          aal: string | null
          audience: string
          challenge: string
          code_hash: string
          created_at: string
          expires_at: string
          used_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          aal?: string | null
          audience: string
          challenge: string
          code_hash: string
          created_at?: string
          expires_at?: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          aal?: string | null
          audience?: string
          challenge?: string
          code_hash?: string
          created_at?: string
          expires_at?: string
          used_at?: string | null
          user_id?: string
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
          audio_listens_count: number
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
          audio_url: string | null
          youtube_url: string | null
        }
        ComputedFields: never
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
          audio_listens_count?: number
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
          audio_url?: string | null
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
          audio_listens_count?: number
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
          audio_url?: string | null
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
          {
            foreignKeyName: "posts_route_destination_country_id_fkey"
            columns: ["route_destination_country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "posts_route_origin_country_id_fkey"
            columns: ["route_origin_country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
        ]
      }
      posts_business_id_backup_20261023: {
        Row: {
          backed_up_at: string | null
          business_id: string | null
          post_id: string | null
        }
        ComputedFields: never
        Insert: {
          backed_up_at?: string | null
          business_id?: string | null
          post_id?: string | null
        }
        Update: {
          backed_up_at?: string | null
          business_id?: string | null
          post_id?: string | null
        }
        Relationships: []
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
        ComputedFields: never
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
        ComputedFields: never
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
          accessibility: Json | null
          accompanying_count: number
          appointed_at: string | null
          appointed_by: string | null
          avatar_url: string | null
          bio: string | null
          birth_date: string | null
          community_visas: number
          companions_count: number
          content_quality: Json | null
          continent: string | null
          country: string | null
          country_code: string | null
          created_at: string | null
          current_city: string | null
          current_city_id: number | null
          deactivated_until: string | null
          deactivation_reason: string | null
          destination_country: string | null
          destination_country_code: string | null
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
          pinned_group_chat_id: string | null
          pinned_topic: Json | null
          pinned_topic_id: string | null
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
        ComputedFields: never
        Insert: {
          accessibility?: Json | null
          accompanying_count?: number
          appointed_at?: string | null
          appointed_by?: string | null
          avatar_url?: string | null
          bio?: string | null
          birth_date?: string | null
          community_visas?: number
          companions_count?: number
          content_quality?: Json | null
          continent?: string | null
          country?: string | null
          country_code?: string | null
          created_at?: string | null
          current_city?: string | null
          current_city_id?: number | null
          deactivated_until?: string | null
          deactivation_reason?: string | null
          destination_country?: string | null
          destination_country_code?: string | null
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
          pinned_group_chat_id?: string | null
          pinned_topic?: Json | null
          pinned_topic_id?: string | null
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
          accessibility?: Json | null
          accompanying_count?: number
          appointed_at?: string | null
          appointed_by?: string | null
          avatar_url?: string | null
          bio?: string | null
          birth_date?: string | null
          community_visas?: number
          companions_count?: number
          content_quality?: Json | null
          continent?: string | null
          country?: string | null
          country_code?: string | null
          created_at?: string | null
          current_city?: string | null
          current_city_id?: number | null
          deactivated_until?: string | null
          deactivation_reason?: string | null
          destination_country?: string | null
          destination_country_code?: string | null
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
          pinned_group_chat_id?: string | null
          pinned_topic?: Json | null
          pinned_topic_id?: string | null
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
          {
            foreignKeyName: "profiles_pinned_group_chat_id_fkey"
            columns: ["pinned_group_chat_id"]
            isOneToOne: false
            referencedRelation: "community_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_pinned_topic_id_fkey"
            columns: ["pinned_topic_id"]
            isOneToOne: false
            referencedRelation: "group_topics"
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
        ComputedFields: never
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
      rec_classify_sweeps: {
        Row: {
          kind: string
          last_at: string
        }
        ComputedFields: never
        Insert: {
          kind: string
          last_at?: string
        }
        Update: {
          kind?: string
          last_at?: string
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
          event_weights: NonNullable<Json>
          experiments: NonNullable<Json>
          home_feed_sessions_rollout_percent: number
          id: boolean
          learning_enabled: boolean
          limits: NonNullable<Json>
          mix: NonNullable<Json>
          profile_interest_map: NonNullable<Json>
          recommendations_enabled: boolean
          rollout_percent: number
          staff_always_enabled: boolean
          surfaces: NonNullable<Json>
          updated_at: string
          updated_by: string | null
          weights: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          event_weights?: NonNullable<Json>
          experiments?: NonNullable<Json>
          home_feed_sessions_rollout_percent?: number
          id?: boolean
          learning_enabled?: boolean
          limits?: NonNullable<Json>
          mix?: NonNullable<Json>
          profile_interest_map?: NonNullable<Json>
          recommendations_enabled?: boolean
          rollout_percent?: number
          staff_always_enabled?: boolean
          surfaces?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
          weights?: NonNullable<Json>
        }
        Update: {
          event_weights?: NonNullable<Json>
          experiments?: NonNullable<Json>
          home_feed_sessions_rollout_percent?: number
          id?: boolean
          learning_enabled?: boolean
          limits?: NonNullable<Json>
          mix?: NonNullable<Json>
          profile_interest_map?: NonNullable<Json>
          recommendations_enabled?: boolean
          rollout_percent?: number
          staff_always_enabled?: boolean
          surfaces?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
          weights?: NonNullable<Json>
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
          panfilo_request_id: string | null
          pin_id: string | null
          post_id: string | null
          reason: string | null
          reported_user_id: string | null
          reporter_id: string | null
          short_id: string | null
          status: string | null
          subject_snapshot: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          message_id?: string | null
          panfilo_request_id?: string | null
          pin_id?: string | null
          post_id?: string | null
          reason?: string | null
          reported_user_id?: string | null
          reporter_id?: string | null
          short_id?: string | null
          status?: string | null
          subject_snapshot?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          message_id?: string | null
          panfilo_request_id?: string | null
          pin_id?: string | null
          post_id?: string | null
          reason?: string | null
          reported_user_id?: string | null
          reporter_id?: string | null
          short_id?: string | null
          status?: string | null
          subject_snapshot?: string | null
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
            foreignKeyName: "reports_panfilo_request_id_fkey"
            columns: ["panfilo_request_id"]
            isOneToOne: false
            referencedRelation: "panfilo_requests"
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
        ComputedFields: never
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
        ComputedFields: never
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
      reviews_ownerless_page_backup_20261023: {
        Row: {
          backed_up_at: string | null
          business_id: string | null
          comment: string | null
          created_at: string | null
          id: string | null
          rating: number | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          backed_up_at?: string | null
          business_id?: string | null
          comment?: string | null
          created_at?: string | null
          id?: string | null
          rating?: number | null
          user_id?: string | null
        }
        Update: {
          backed_up_at?: string | null
          business_id?: string | null
          comment?: string | null
          created_at?: string | null
          id?: string | null
          rating?: number | null
          user_id?: string | null
        }
        Relationships: []
      }
      reviews_unverified_20261024: {
        Row: {
          business_id: string | null
          comment: string | null
          created_at: string | null
          id: string
          rating: number | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id?: string | null
          comment?: string | null
          created_at?: string | null
          id?: string
          rating?: number | null
          user_id?: string | null
        }
        Update: {
          business_id?: string | null
          comment?: string | null
          created_at?: string | null
          id?: string
          rating?: number | null
          user_id?: string | null
        }
        Relationships: []
      }
      saved_collection_items: {
        Row: {
          added_at: string
          collection_id: string
          saved_item_id: string
          user_id: string
        }
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
            referencedRelation: "talent_jobs"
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
            foreignKeyName: "saved_items_market_item_id_fkey"
            columns: ["market_item_id"]
            isOneToOne: false
            referencedRelation: "market_items"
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
        ComputedFields: never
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
        ComputedFields: never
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
          lexeme?: never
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
          lexeme?: never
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
      service_booking_payment_requests: {
        Row: {
          amount_cents: number
          booking_id: string
          business_id: string
          created_at: string
          crypto_hash: string | null
          currency: string
          handled_at: string | null
          handled_by: string | null
          handled_note: string | null
          id: string
          method: string
          note: string | null
          proof_note: string | null
          reference: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          booking_id: string
          business_id: string
          created_at?: string
          crypto_hash?: string | null
          currency: string
          handled_at?: string | null
          handled_by?: string | null
          handled_note?: string | null
          id?: string
          method: string
          note?: string | null
          proof_note?: string | null
          reference?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          amount_cents?: number
          booking_id?: string
          business_id?: string
          created_at?: string
          crypto_hash?: string | null
          currency?: string
          handled_at?: string | null
          handled_by?: string | null
          handled_note?: string | null
          id?: string
          method?: string
          note?: string | null
          proof_note?: string | null
          reference?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "service_booking_payment_requests_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_booking_payment_requests_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_booking_payment_requests_handled_by_fkey"
            columns: ["handled_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_booking_payment_requests_handled_by_fkey"
            columns: ["handled_by"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_booking_payment_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_booking_payment_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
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
          excludes: string[]
          includes: string[]
          moderated_at: string | null
          moderated_by: string | null
          name: string | null
          paused: boolean
          price: number
          requirements: string[]
          session_minutes: number
          status: string
          title: string | null
          turnaround_unit: string | null
          turnaround_value: number | null
          updated_at: string
          video_mode: string
          takes_bookings: boolean | null
        }
        ComputedFields: "takes_bookings"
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
          excludes?: string[]
          id?: string
          includes?: string[]
          moderated_at?: string | null
          moderated_by?: string | null
          name?: string | null
          paused?: boolean
          price?: number
          requirements?: string[]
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
          excludes?: string[]
          id?: string
          includes?: string[]
          moderated_at?: string | null
          moderated_by?: string | null
          name?: string | null
          paused?: boolean
          price?: number
          requirements?: string[]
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
          {
            foreignKeyName: "services_currency_fkey"
            columns: ["currency"]
            isOneToOne: false
            referencedRelation: "financial_currencies"
            referencedColumns: ["code"]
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
          metadata: NonNullable<Json>
          new_state: string | null
          previous_state: string | null
          short_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          business_page_id?: string | null
          correlation_id?: string | null
          created_at?: string
          id?: never
          metadata?: NonNullable<Json>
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
          metadata?: NonNullable<Json>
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
      short_counter_deltas: {
        Row: {
          business_page_id: string
          completions: number
          created_at: string
          day: string
          follows: number
          id: number
          impressions: number
          negatives: number
          profile_visits: number
          shares: number
          short_id: string
          unique_viewers: number
          views: number
          watch_ms: number
        }
        ComputedFields: never
        Insert: {
          business_page_id: string
          completions?: number
          created_at?: string
          day: string
          follows?: number
          id?: never
          impressions?: number
          negatives?: number
          profile_visits?: number
          shares?: number
          short_id: string
          unique_viewers?: number
          views?: number
          watch_ms?: number
        }
        Update: {
          business_page_id?: string
          completions?: number
          created_at?: string
          day?: string
          follows?: number
          id?: never
          impressions?: number
          negatives?: number
          profile_visits?: number
          shares?: number
          short_id?: string
          unique_viewers?: number
          views?: number
          watch_ms?: number
        }
        Relationships: []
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
      short_reposts: {
        Row: {
          created_at: string
          id: string
          short_id: string
          user_id: string
        }
        ComputedFields: never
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
      short_uploads: {
        Row: {
          attempt_count: number
          business_page_id: string
          completed_at: string | null
          completed_signed_at: string | null
          created_at: string
          declared_size_bytes: number | null
          failure_reason: string | null
          id: string
          idempotency_key: string | null
          part_size_bytes: number | null
          parts: NonNullable<Json>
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
        ComputedFields: never
        Insert: {
          attempt_count?: number
          business_page_id: string
          completed_at?: string | null
          completed_signed_at?: string | null
          created_at?: string
          declared_size_bytes?: number | null
          failure_reason?: string | null
          id?: string
          idempotency_key?: string | null
          part_size_bytes?: number | null
          parts?: NonNullable<Json>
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
          completed_signed_at?: string | null
          created_at?: string
          declared_size_bytes?: number | null
          failure_reason?: string | null
          id?: string
          idempotency_key?: string | null
          part_size_bytes?: number | null
          parts?: NonNullable<Json>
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
          negative_counted: boolean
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
        ComputedFields: never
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
          negative_counted?: boolean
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
          negative_counted?: boolean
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
        ComputedFields: never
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
          hashtags: string[]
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
          route_destination_country_id: string | null
          route_origin_country_id: string | null
          route_phrase: string | null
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
          shorts_is_visible: boolean | null
        }
        ComputedFields: "shorts_is_visible"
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
          hashtags?: string[]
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
          route_destination_country_id?: string | null
          route_origin_country_id?: string | null
          route_phrase?: string | null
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
          hashtags?: string[]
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
          route_destination_country_id?: string | null
          route_origin_country_id?: string | null
          route_phrase?: string | null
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
          {
            foreignKeyName: "shorts_route_destination_country_id_fkey"
            columns: ["route_destination_country_id"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shorts_route_origin_country_id_fkey"
            columns: ["route_origin_country_id"]
            isOneToOne: false
            referencedRelation: "countries"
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
        ComputedFields: never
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
      shorts_rescore_pending: {
        Row: {
          queued_at: string
          short_id: string
        }
        ComputedFields: never
        Insert: {
          queued_at?: string
          short_id: string
        }
        Update: {
          queued_at?: string
          short_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shorts_rescore_pending_short_id_fkey"
            columns: ["short_id"]
            isOneToOne: true
            referencedRelation: "shorts"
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
          ranking: NonNullable<Json>
          shorts_enabled: boolean
          sponsored_enabled: boolean
          total_storage_bytes_limit: number
          updated_at: string
          updated_by: string | null
          upload_ttl_seconds: number
        }
        ComputedFields: never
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
          ranking?: NonNullable<Json>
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
          ranking?: NonNullable<Json>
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
      social_toggle_receipts: {
        Row: {
          applied_at: string
          message_id: string
        }
        ComputedFields: never
        Insert: {
          applied_at?: string
          message_id: string
        }
        Update: {
          applied_at?: string
          message_id?: string
        }
        Relationships: []
      }
      specialist_verification_audit: {
        Row: {
          action: string
          actor_id: string | null
          actor_kind: string
          business_id: string | null
          created_at: string
          id: number
          metadata: NonNullable<Json>
          verification_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          actor_kind: string
          business_id?: string | null
          created_at?: string
          id?: never
          metadata?: NonNullable<Json>
          verification_id?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_kind?: string
          business_id?: string | null
          created_at?: string
          id?: never
          metadata?: NonNullable<Json>
          verification_id?: string | null
        }
        Relationships: []
      }
      specialist_verification_locations: {
        Row: {
          accuracy_m: number | null
          latitude: number
          located_at: string
          longitude: number
          recorded_at: string
          verification_id: string
        }
        ComputedFields: never
        Insert: {
          accuracy_m?: number | null
          latitude: number
          located_at: string
          longitude: number
          recorded_at?: string
          verification_id: string
        }
        Update: {
          accuracy_m?: number | null
          latitude?: number
          located_at?: string
          longitude?: number
          recorded_at?: string
          verification_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "specialist_verification_locations_verification_id_fkey"
            columns: ["verification_id"]
            isOneToOne: true
            referencedRelation: "specialist_verifications"
            referencedColumns: ["id"]
          },
        ]
      }
      specialist_verifications: {
        Row: {
          business_id: string
          country_code: string
          created_at: string
          id: string
          legal_name: string
          registration_number: string | null
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          revoke_reason: string | null
          revoked_at: string | null
          revoked_by: string | null
          status: string
          submitted_by: string
          tax_id: string
          website_url: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          country_code: string
          created_at?: string
          id?: string
          legal_name: string
          registration_number?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          revoke_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          status?: string
          submitted_by: string
          tax_id: string
          website_url?: string | null
        }
        Update: {
          business_id?: string
          country_code?: string
          created_at?: string
          id?: string
          legal_name?: string
          registration_number?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          revoke_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          status?: string
          submitted_by?: string
          tax_id?: string
          website_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "specialist_verifications_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "business_profiles"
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
        ComputedFields: never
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
        ComputedFields: never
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
      talent_application_events: {
        Row: {
          actor_id: string | null
          actor_kind: string
          application_id: string
          created_at: string
          from_stage: string | null
          id: number
          kind: string
          organization_id: string
          to_stage: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          actor_kind: string
          application_id: string
          created_at?: string
          from_stage?: string | null
          id?: never
          kind: string
          organization_id: string
          to_stage?: string | null
        }
        Update: {
          actor_id?: string | null
          actor_kind?: string
          application_id?: string
          created_at?: string
          from_stage?: string | null
          id?: never
          kind?: string
          organization_id?: string
          to_stage?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "talent_application_events_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "talent_applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talent_application_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      talent_applications: {
        Row: {
          applicant_id: string
          cover_letter: string | null
          created_at: string
          cv_key: string | null
          id: string
          job_id: string
          organization_id: string
          profile_snapshot: Json | null
          profile_version: number | null
          stage: string
          stage_changed_at: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          applicant_id: string
          cover_letter?: string | null
          created_at?: string
          cv_key?: string | null
          id?: string
          job_id: string
          organization_id: string
          profile_snapshot?: Json | null
          profile_version?: number | null
          stage?: string
          stage_changed_at?: string
          updated_at?: string
        }
        Update: {
          applicant_id?: string
          cover_letter?: string | null
          created_at?: string
          cv_key?: string | null
          id?: string
          job_id?: string
          organization_id?: string
          profile_snapshot?: Json | null
          profile_version?: number | null
          stage?: string
          stage_changed_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "talent_applications_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "talent_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talent_applications_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      talent_interviews: {
        Row: {
          application_id: string
          created_at: string
          created_by: string | null
          details: string | null
          duration_minutes: number
          id: string
          mode: string
          organization_id: string
          scheduled_at: string
          status: string
        }
        ComputedFields: never
        Insert: {
          application_id: string
          created_at?: string
          created_by?: string | null
          details?: string | null
          duration_minutes?: number
          id?: string
          mode: string
          organization_id: string
          scheduled_at: string
          status?: string
        }
        Update: {
          application_id?: string
          created_at?: string
          created_by?: string | null
          details?: string | null
          duration_minutes?: number
          id?: string
          mode?: string
          organization_id?: string
          scheduled_at?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "talent_interviews_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "talent_applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talent_interviews_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      talent_jobs: {
        Row: {
          accepts_foreign_candidates: boolean | null
          applications_count: number
          city: string | null
          closes_at: string | null
          country_code: string
          created_at: string
          created_by: string | null
          description: string
          employment_type: string
          id: string
          min_education: string | null
          min_experience_years: number | null
          organization_id: string
          origin_country_codes: string[]
          published_at: string | null
          relocation_support: boolean
          required_languages: NonNullable<Json>
          salary_currency: string | null
          salary_max: number | null
          salary_min: number | null
          salary_period: string | null
          skills: string[]
          status: string
          title: string
          updated_at: string
          visa_sponsorship: boolean
          workplace: string
        }
        ComputedFields: never
        Insert: {
          accepts_foreign_candidates?: boolean | null
          applications_count?: number
          city?: string | null
          closes_at?: string | null
          country_code: string
          created_at?: string
          created_by?: string | null
          description: string
          employment_type: string
          id?: string
          min_education?: string | null
          min_experience_years?: number | null
          organization_id: string
          origin_country_codes?: string[]
          published_at?: string | null
          relocation_support?: boolean
          required_languages?: NonNullable<Json>
          salary_currency?: string | null
          salary_max?: number | null
          salary_min?: number | null
          salary_period?: string | null
          skills?: string[]
          status?: string
          title: string
          updated_at?: string
          visa_sponsorship?: boolean
          workplace: string
        }
        Update: {
          accepts_foreign_candidates?: boolean | null
          applications_count?: number
          city?: string | null
          closes_at?: string | null
          country_code?: string
          created_at?: string
          created_by?: string | null
          description?: string
          employment_type?: string
          id?: string
          min_education?: string | null
          min_experience_years?: number | null
          organization_id?: string
          origin_country_codes?: string[]
          published_at?: string | null
          relocation_support?: boolean
          required_languages?: NonNullable<Json>
          salary_currency?: string | null
          salary_max?: number | null
          salary_min?: number | null
          salary_period?: string | null
          skills?: string[]
          status?: string
          title?: string
          updated_at?: string
          visa_sponsorship?: boolean
          workplace?: string
        }
        Relationships: [
          {
            foreignKeyName: "talent_jobs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      talent_notes: {
        Row: {
          application_id: string
          author_id: string | null
          body: string
          created_at: string
          id: string
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          application_id: string
          author_id?: string | null
          body: string
          created_at?: string
          id?: string
          organization_id: string
        }
        Update: {
          application_id?: string
          author_id?: string | null
          body?: string
          created_at?: string
          id?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "talent_notes_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "talent_applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talent_notes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      talent_profile_certificates: {
        Row: {
          credential_id: string | null
          credential_url: string | null
          description: string | null
          expires_month: number | null
          expires_year: number | null
          id: string
          issue_month: number | null
          issue_year: number | null
          issuer: string | null
          name: string
          profile_id: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          credential_id?: string | null
          credential_url?: string | null
          description?: string | null
          expires_month?: number | null
          expires_year?: number | null
          id?: string
          issue_month?: number | null
          issue_year?: number | null
          issuer?: string | null
          name: string
          profile_id: string
          sort_order?: number
        }
        Update: {
          credential_id?: string | null
          credential_url?: string | null
          description?: string | null
          expires_month?: number | null
          expires_year?: number | null
          id?: string
          issue_month?: number | null
          issue_year?: number | null
          issuer?: string | null
          name?: string
          profile_id?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "talent_profile_certificates_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "talent_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      talent_profile_education: {
        Row: {
          city: string | null
          country_code: string | null
          description: string | null
          end_month: number | null
          end_year: number | null
          field_of_study: string | null
          id: string
          institution: string | null
          is_current: boolean
          profile_id: string
          qualification: string | null
          sort_order: number
          start_month: number | null
          start_year: number | null
        }
        ComputedFields: never
        Insert: {
          city?: string | null
          country_code?: string | null
          description?: string | null
          end_month?: number | null
          end_year?: number | null
          field_of_study?: string | null
          id?: string
          institution?: string | null
          is_current?: boolean
          profile_id: string
          qualification?: string | null
          sort_order?: number
          start_month?: number | null
          start_year?: number | null
        }
        Update: {
          city?: string | null
          country_code?: string | null
          description?: string | null
          end_month?: number | null
          end_year?: number | null
          field_of_study?: string | null
          id?: string
          institution?: string | null
          is_current?: boolean
          profile_id?: string
          qualification?: string | null
          sort_order?: number
          start_month?: number | null
          start_year?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "talent_profile_education_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "talent_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      talent_profile_events: {
        Row: {
          created_at: string
          detail: NonNullable<Json>
          id: number
          kind: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detail?: NonNullable<Json>
          id?: never
          kind: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          detail?: NonNullable<Json>
          id?: never
          kind?: string
          user_id?: string | null
        }
        Relationships: []
      }
      talent_profile_experiences: {
        Row: {
          achievements: string | null
          city: string | null
          company: string | null
          country_code: string | null
          description: string | null
          end_month: number | null
          end_year: number | null
          id: string
          is_current: boolean
          job_title: string | null
          profile_id: string
          sort_order: number
          start_month: number | null
          start_year: number | null
        }
        ComputedFields: never
        Insert: {
          achievements?: string | null
          city?: string | null
          company?: string | null
          country_code?: string | null
          description?: string | null
          end_month?: number | null
          end_year?: number | null
          id?: string
          is_current?: boolean
          job_title?: string | null
          profile_id: string
          sort_order?: number
          start_month?: number | null
          start_year?: number | null
        }
        Update: {
          achievements?: string | null
          city?: string | null
          company?: string | null
          country_code?: string | null
          description?: string | null
          end_month?: number | null
          end_year?: number | null
          id?: string
          is_current?: boolean
          job_title?: string | null
          profile_id?: string
          sort_order?: number
          start_month?: number | null
          start_year?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "talent_profile_experiences_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "talent_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      talent_profile_languages: {
        Row: {
          id: string
          language: string
          level: string | null
          profile_id: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          id?: string
          language: string
          level?: string | null
          profile_id: string
          sort_order?: number
        }
        Update: {
          id?: string
          language?: string
          level?: string | null
          profile_id?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "talent_profile_languages_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "talent_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      talent_profile_references: {
        Row: {
          company: string | null
          email: string | null
          id: string
          name: string
          note: string | null
          phone: string | null
          position: string | null
          profile_id: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          company?: string | null
          email?: string | null
          id?: string
          name: string
          note?: string | null
          phone?: string | null
          position?: string | null
          profile_id: string
          sort_order?: number
        }
        Update: {
          company?: string | null
          email?: string | null
          id?: string
          name?: string
          note?: string | null
          phone?: string | null
          position?: string | null
          profile_id?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "talent_profile_references_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "talent_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      talent_profile_skills: {
        Row: {
          id: string
          level: number | null
          name: string
          profile_id: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          id?: string
          level?: number | null
          name: string
          profile_id: string
          sort_order?: number
        }
        Update: {
          id?: string
          level?: number | null
          name?: string
          profile_id?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "talent_profile_skills_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "talent_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      talent_profile_tags: {
        Row: {
          id: string
          kind: string
          label: string
          profile_id: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          id?: string
          kind: string
          label: string
          profile_id: string
          sort_order?: number
        }
        Update: {
          id?: string
          kind?: string
          label?: string
          profile_id?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "talent_profile_tags_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "talent_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      talent_profile_views: {
        Row: {
          organization_id: string
          profile_id: string
          viewed_at: string
          viewed_by: string | null
          viewed_on: string
        }
        ComputedFields: never
        Insert: {
          organization_id: string
          profile_id: string
          viewed_at?: string
          viewed_by?: string | null
          viewed_on?: string
        }
        Update: {
          organization_id?: string
          profile_id?: string
          viewed_at?: string
          viewed_by?: string | null
          viewed_on?: string
        }
        Relationships: [
          {
            foreignKeyName: "talent_profile_views_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "talent_profile_views_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "talent_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      talent_profiles: {
        Row: {
          accent: string
          address: string | null
          address_visibility: string
          availability_date: string | null
          city: string | null
          country_code: string | null
          created_at: string
          discoverable: boolean
          driving_license: string | null
          email_visibility: string
          full_name: string | null
          headline: string | null
          hidden_sections: string[]
          id: string
          linkedin_url: string | null
          needs_visa_sponsorship: boolean | null
          open_to_relocation: boolean | null
          phone: string | null
          phone_visibility: string
          photo_shape: string
          photo_source: string
          photo_url: string | null
          portfolio_url: string | null
          professional_email: string | null
          references_on_request: boolean
          references_visibility: string
          remote_availability: string | null
          status: string
          summary: string | null
          target_country_codes: string[]
          template_id: string
          updated_at: string
          user_id: string
          version: number
          visibility: string
          work_authorization_country_codes: string[]
          talent_discoverable: boolean | null
        }
        ComputedFields: "talent_discoverable"
        Insert: {
          accent?: string
          address?: string | null
          address_visibility?: string
          availability_date?: string | null
          city?: string | null
          country_code?: string | null
          created_at?: string
          discoverable?: boolean
          driving_license?: string | null
          email_visibility?: string
          full_name?: string | null
          headline?: string | null
          hidden_sections?: string[]
          id?: string
          linkedin_url?: string | null
          needs_visa_sponsorship?: boolean | null
          open_to_relocation?: boolean | null
          phone?: string | null
          phone_visibility?: string
          photo_shape?: string
          photo_source?: string
          photo_url?: string | null
          portfolio_url?: string | null
          professional_email?: string | null
          references_on_request?: boolean
          references_visibility?: string
          remote_availability?: string | null
          status?: string
          summary?: string | null
          target_country_codes?: string[]
          template_id?: string
          updated_at?: string
          user_id: string
          version?: number
          visibility?: string
          work_authorization_country_codes?: string[]
        }
        Update: {
          accent?: string
          address?: string | null
          address_visibility?: string
          availability_date?: string | null
          city?: string | null
          country_code?: string | null
          created_at?: string
          discoverable?: boolean
          driving_license?: string | null
          email_visibility?: string
          full_name?: string | null
          headline?: string | null
          hidden_sections?: string[]
          id?: string
          linkedin_url?: string | null
          needs_visa_sponsorship?: boolean | null
          open_to_relocation?: boolean | null
          phone?: string | null
          phone_visibility?: string
          photo_shape?: string
          photo_source?: string
          photo_url?: string | null
          portfolio_url?: string | null
          professional_email?: string | null
          references_on_request?: boolean
          references_visibility?: string
          remote_availability?: string | null
          status?: string
          summary?: string | null
          target_country_codes?: string[]
          template_id?: string
          updated_at?: string
          user_id?: string
          version?: number
          visibility?: string
          work_authorization_country_codes?: string[]
        }
        Relationships: []
      }
      time_zone_names: {
        Row: {
          name: string
        }
        ComputedFields: never
        Insert: {
          name: string
        }
        Update: {
          name?: string
        }
        Relationships: []
      }
      transfer_evidence: {
        Row: {
          accuracy_m: number | null
          created_at: string
          id: string
          latitude: number | null
          located_at: string | null
          longitude: number | null
          network_country: string | null
          photo_delete_reason: string | null
          photo_deleted_at: string | null
          photo_deleted_by: string | null
          photo_key: string | null
          photo_taken_at: string | null
          purpose: string
          reference: string | null
          source: string | null
          used_at: string | null
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          accuracy_m?: number | null
          created_at?: string
          id?: string
          latitude?: number | null
          located_at?: string | null
          longitude?: number | null
          network_country?: string | null
          photo_delete_reason?: string | null
          photo_deleted_at?: string | null
          photo_deleted_by?: string | null
          photo_key?: string | null
          photo_taken_at?: string | null
          purpose: string
          reference?: string | null
          source?: string | null
          used_at?: string | null
          user_agent?: string | null
          user_id: string
        }
        Update: {
          accuracy_m?: number | null
          created_at?: string
          id?: string
          latitude?: number | null
          located_at?: string | null
          longitude?: number | null
          network_country?: string | null
          photo_delete_reason?: string | null
          photo_deleted_at?: string | null
          photo_deleted_by?: string | null
          photo_key?: string | null
          photo_taken_at?: string | null
          purpose?: string
          reference?: string | null
          source?: string | null
          used_at?: string | null
          user_agent?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "transfer_evidence_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transfer_evidence_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      transfer_evidence_purge_queue: {
        Row: {
          id: string
          photo_key: string
          queued_at: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          photo_key: string
          queued_at?: string
        }
        Update: {
          id?: string
          photo_key?: string
          queued_at?: string
        }
        Relationships: []
      }
      turismo_journey_comment_blog_mentions: {
        Row: {
          article_id: string
          author_id: string
          comment_id: string
          created_at: string
        }
        ComputedFields: never
        Insert: {
          article_id: string
          author_id: string
          comment_id: string
          created_at?: string
        }
        Update: {
          article_id?: string
          author_id?: string
          comment_id?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "turismo_journey_comment_blog_mentions_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "blog_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turismo_journey_comment_blog_mentions_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turismo_journey_comment_blog_mentions_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turismo_journey_comment_blog_mentions_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "turismo_journey_comments"
            referencedColumns: ["id"]
          },
        ]
      }
      turismo_journey_comment_dislikes: {
        Row: {
          author_id: string
          comment_id: string
          created_at: string
          id: string
        }
        ComputedFields: never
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
            foreignKeyName: "turismo_journey_comment_dislikes_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turismo_journey_comment_dislikes_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turismo_journey_comment_dislikes_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "turismo_journey_comments"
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
        ComputedFields: never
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
      turismo_journey_comment_mentions: {
        Row: {
          author_id: string
          comment_id: string
          created_at: string
          mentioned_user_id: string
        }
        ComputedFields: never
        Insert: {
          author_id: string
          comment_id: string
          created_at?: string
          mentioned_user_id: string
        }
        Update: {
          author_id?: string
          comment_id?: string
          created_at?: string
          mentioned_user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "turismo_journey_comment_mentions_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turismo_journey_comment_mentions_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turismo_journey_comment_mentions_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "turismo_journey_comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turismo_journey_comment_mentions_mentioned_user_id_fkey"
            columns: ["mentioned_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "turismo_journey_comment_mentions_mentioned_user_id_fkey"
            columns: ["mentioned_user_id"]
            isOneToOne: false
            referencedRelation: "profiles_private"
            referencedColumns: ["id"]
          },
        ]
      }
      turismo_journey_comments: {
        Row: {
          author_id: string
          content: string
          created_at: string
          dislikes_count: number
          id: string
          journey_id: string
          likes_count: number
          parent_id: string | null
        }
        ComputedFields: never
        Insert: {
          author_id: string
          content: string
          created_at?: string
          dislikes_count?: number
          id?: string
          journey_id: string
          likes_count?: number
          parent_id?: string | null
        }
        Update: {
          author_id?: string
          content?: string
          created_at?: string
          dislikes_count?: number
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
        Insert: {
          background_id?: string | null
          comments_count?: number
          created_at?: string | null
          description?: string | null
          duration_seconds?: number | null
          expires_at?: string | null
          geom?: never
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
          geom?: never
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
          parts: NonNullable<Json>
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
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string
          declared_size_bytes?: number | null
          failure_reason?: string | null
          id?: string
          idempotency_key?: string | null
          part_size_bytes?: number | null
          parts?: NonNullable<Json>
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
          parts?: NonNullable<Json>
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
          business_role: string | null
          financial_role: string | null
          role: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ads_role?: string | null
          business_role?: string | null
          financial_role?: string | null
          role?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          ads_role?: string | null
          business_role?: string | null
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
          permissions: NonNullable<Json>
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id: string
          is_active?: boolean
          permissions?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          permissions?: NonNullable<Json>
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
        ComputedFields: never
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
        ComputedFields: never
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
          accessibility: Json | null
          appointed_at: string | null
          appointed_by: string | null
          avatar_url: string | null
          bio: string | null
          birth_date: string | null
          community_visas: number | null
          content_quality: Json | null
          continent: string | null
          country: string | null
          country_code: string | null
          created_at: string | null
          current_city: string | null
          current_city_id: number | null
          deactivated_until: string | null
          deactivation_reason: string | null
          destination_country: string | null
          destination_country_code: string | null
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
          origin_city_id: number | null
          origin_continent: string | null
          origin_country: string | null
          origin_country_code: string | null
          pinned_topic: Json | null
          platform_role: string | null
          poster_background_id: string | null
          poster_url: string | null
          preferred_language: string | null
          profession: string | null
          role: string | null
          spoken_languages: string[] | null
          status: string | null
          theme: string | null
          username: string | null
        }
        ComputedFields: never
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
      accessibility_prefs_valid: { Args: { p: Json }; Returns: boolean }
      account_delete_self: { Args: Record<PropertyKey, never>; Returns: Json }
      account_exit_hold: { Args: { p_user_id: string }; Returns: Json }
      account_exit_hold_self: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      account_in_good_standing: {
        Args: { p_user_id: string }
        Returns: boolean
      }
      account_set_accessibility: { Args: { p_prefs: Json }; Returns: Json }
      account_set_content_quality: { Args: { p_prefs: Json }; Returns: Json }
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
      admin_dashboard_overview: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_grant_credits: {
        Args: { p_amount: number; p_reason: string; p_user_id: string }
        Returns: Json
      }
      admin_has_security_code: { Args: { p_key: string }; Returns: boolean }
      admin_mentoring_video_state: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_message_recipient_is_staff: {
        Args: { p_receiver: string }
        Returns: boolean
      }
      admin_request_compliance: {
        Args: { p_reason?: string; p_type: string; p_user_id: string }
        Returns: Json
      }
      admin_reset_staff_mfa: {
        Args: { p_code: string; p_user_id: string }
        Returns: Json
      }
      admin_set_mentoring_video: {
        Args: { p_code?: string; p_enabled: boolean }
        Returns: Json
      }
      admin_set_post_moderation: {
        Args: { p_code: string; p_enabled: boolean }
        Returns: Json
      }
      admin_set_security_code: {
        Args: { p_current_code?: string; p_key: string; p_new_code: string }
        Returns: Json
      }
      admin_set_staff_second_factor_deadline: {
        Args: { p_enrol_by: string }
        Returns: Json
      }
      ads_access: { Args: Record<PropertyKey, never>; Returns: Json }
      ads_account_preferences: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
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
        Args: { p_limit?: number; p_status?: string }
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
      ads_admin_queue: { Args: Record<PropertyKey, never>; Returns: Json }
      ads_admin_record_dispute_loss: {
        Args: { p_payment_id: string; p_reason: string }
        Returns: Json
      }
      ads_admin_reject_manual_deposit: {
        Args: { p_deposit_id: string; p_note: string }
        Returns: Json
      }
      ads_admin_require: { Args: { p_admin: boolean }; Returns: undefined }
      ads_admin_resolve_case: {
        Args: { p_case_id: string; p_note: string }
        Returns: Json
      }
      ads_admin_resolve_report: {
        Args: { p_action: string; p_note: string; p_unit_id: string }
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
      ads_admin_settings: { Args: Record<PropertyKey, never>; Returns: Json }
      ads_admin_transfer_evidence: {
        Args: { p_references: string[] }
        Returns: Json
      }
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
      ads_bootstrap: { Args: Record<PropertyKey, never>; Returns: Json }
      ads_campaign_report: {
        Args: { p_account_id: string; p_from: string; p_to: string }
        Returns: Json
      }
      ads_campaign_spend_on: {
        Args: { p_campaign_id: string; p_day: string }
        Returns: number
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
      ads_cancel_manual_deposit: {
        Args: { p_deposit_id: string }
        Returns: Json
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
      ads_config: { Args: Record<PropertyKey, never>; Returns: Json }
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
      ads_fail_deposit: { Args: { p_payment_id: string }; Returns: undefined }
      ads_flag: { Args: { p_key: string }; Returns: boolean }
      ads_get_campaign: {
        Args: { p_account_id: string; p_campaign_id: string }
        Returns: Json
      }
      ads_guide_get: { Args: Record<PropertyKey, never>; Returns: Json }
      ads_guide_set: {
        Args: { p_chapter: string; p_done?: boolean; p_step: number }
        Returns: Json
      }
      ads_hold_account: {
        Args: { p_kind: string; p_payment_id: string }
        Returns: Json
      }
      ads_ingest_events: { Args: { p_events: Json }; Returns: Json }
      ads_ingest_events_v2: {
        Args: {
          p_events: Json
          p_preview?: boolean
          p_user_id: string
          p_viewer_country: string
        }
        Returns: Json
      }
      ads_inventory_config: { Args: Record<PropertyKey, never>; Returns: Json }
      ads_inventory_preview: { Args: { p_user_id: string }; Returns: Json }
      ads_inventory_units: { Args: { p_preview: boolean }; Returns: Json }
      ads_invite_member: {
        Args: { p_account_id: string; p_email: string; p_role: string }
        Returns: Json
      }
      ads_is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      ads_is_staff: { Args: Record<PropertyKey, never>; Returns: boolean }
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
        Args: Record<PropertyKey, never>
        Returns: {
          ad_account_id: string
          campaign_id: string
          field: string
          from_entries: number
          projected: number
        }[]
      }
      ads_lifecycle_tick: { Args: Record<PropertyKey, never>; Returns: Json }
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
      ads_list_leads: {
        Args: { p_account_id: string; p_limit?: number; p_offset?: number }
        Returns: Json
      }
      ads_list_manual_deposits: {
        Args: { p_account_id: string }
        Returns: Json
      }
      ads_list_members: { Args: { p_account_id: string }; Returns: Json }
      ads_mark_campaign_promote_post: {
        Args: { p_account_id: string; p_campaign_id: string }
        Returns: undefined
      }
      ads_member_role: { Args: { p_account_id: string }; Returns: string }
      ads_mint_conversion_token: {
        Args: {
          p_placement: string
          p_token: string
          p_unit_id: string
          p_user_id: string
        }
        Returns: undefined
      }
      ads_normalize_targeting: { Args: { p_targeting: Json }; Returns: Json }
      ads_objective_allowed: {
        Args: { p_objective: string; p_tier: string }
        Returns: boolean
      }
      ads_permissions: { Args: { p_role: string }; Returns: Json }
      ads_placement_flag: { Args: { p_code: string }; Returns: boolean }
      ads_policy_screen: { Args: { p_text: string }; Returns: Json }
      ads_post_promote_reference: {
        Args: { p_account_id: string; p_post_id: string }
        Returns: Json
      }
      ads_promote_post_targets: { Args: { p_post_id: string }; Returns: Json }
      ads_record_payment_reversal: {
        Args: {
          p_kind: string
          p_payment_id: string
          p_provider_ref: string
          p_total_reversed_cents: number
        }
        Returns: Json
      }
      ads_record_site_conversion: {
        Args: { p_event_name?: string; p_token: string }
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
      ads_register_video_asset: {
        Args: {
          p_account_id: string
          p_byte_size: number
          p_duration_ms: number
          p_height: number
          p_media_key: string
          p_poster_asset_id: string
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
      ads_report_unit: {
        Args: {
          p_details: string
          p_reason: string
          p_unit_id: string
          p_user_id: string
        }
        Returns: Json
      }
      ads_request_manual_deposit: {
        Args: { p_account_id: string; p_amount_cents: number; p_note?: string }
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
      ads_rollup_delivery: { Args: Record<PropertyKey, never>; Returns: Json }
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
      ads_set_account_accessibility: { Args: { p_prefs: Json }; Returns: Json }
      ads_set_account_theme: { Args: { p_theme: string }; Returns: Json }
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
      ads_submit_lead: {
        Args: {
          p_email: string
          p_full_name: string
          p_phone?: string
          p_placement?: string
          p_unit_id: string
        }
        Returns: Json
      }
      ads_talent_job_reference: {
        Args: { p_account_id: string; p_job_id: string }
        Returns: Json
      }
      ads_type_is_high_risk: { Args: { p_type: string }; Returns: boolean }
      ads_unit_placements: {
        Args: {
          p_format: string
          p_ignore_flags?: boolean
          p_mode: string
          p_placements: string[]
        }
        Returns: string[]
      }
      ads_update_account: {
        Args: { p_account_id: string; p_country_code?: string; p_name: string }
        Returns: Json
      }
      ads_user_is_staff: { Args: { p_user_id: string }; Returns: boolean }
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
      ai_begin_subscription_checkout: {
        Args: { p_plan_id: string; p_session_id: string }
        Returns: Json
      }
      ai_begin_turn: {
        Args: {
          p_estimated_input_tokens: number
          p_feature: string
          p_max_output_tokens: number
          p_model_id: string
        }
        Returns: Json
      }
      ai_can_manage: { Args: Record<PropertyKey, never>; Returns: boolean }
      ai_cancel_my_credit_request: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      ai_cancel_my_request: { Args: Record<PropertyKey, never>; Returns: Json }
      ai_credits_for_tokens: {
        Args: {
          p_input_tokens: number
          p_model_id: string
          p_output_tokens: number
        }
        Returns: number
      }
      ai_my_usage_status: { Args: Record<PropertyKey, never>; Returns: Json }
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
          p_reservation: Omit<
            Database["public"]["Tables"]["ai_turn_reservations"]["Row"],
            Database["public"]["Tables"]["ai_turn_reservations"]["ComputedFields"]
          >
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
      ai_source_facts_admin_list: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      ai_source_facts_admin_upsert: {
        Args: { p_body: string; p_scope: string; p_source: string }
        Returns: Json
      }
      ai_source_refresh_claim: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      ai_source_refresh_order: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      ai_source_refresh_status: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      ai_source_refresh_store: {
        Args: {
          p_body: string
          p_finish: boolean
          p_order: string
          p_scope: string
          p_source: string
        }
        Returns: Json
      }
      ai_stripe_activate_subscription: {
        Args: {
          p_period_end?: string
          p_plan_id: string
          p_session_id: string
          p_stripe_customer_id?: string
          p_stripe_subscription_id: string
          p_user_id: string
        }
        Returns: Json
      }
      ai_stripe_event_begin: {
        Args: { p_event_id: string; p_type: string }
        Returns: Json
      }
      ai_stripe_event_finish: {
        Args: { p_event_id: string; p_outcome?: Json }
        Returns: Json
      }
      ai_stripe_expire_checkout: {
        Args: { p_session_id: string }
        Returns: Json
      }
      ai_stripe_grant_included_credits: {
        Args: {
          p_plan: Omit<
            Database["public"]["Tables"]["ai_plans"]["Row"],
            Database["public"]["Tables"]["ai_plans"]["ComputedFields"]
          >
          p_reason: string
          p_user_id: string
        }
        Returns: number
      }
      ai_stripe_renew_subscription: {
        Args: {
          p_grant_credits?: boolean
          p_invoice_id: string
          p_period_end: string
          p_stripe_subscription_id: string
        }
        Returns: Json
      }
      ai_stripe_sync_subscription: {
        Args: {
          p_cancel_at_period_end?: boolean
          p_period_end?: string
          p_status: string
          p_stripe_subscription_id: string
        }
        Returns: Json
      }
      ai_usage_state: { Args: { p_user_id: string }; Returns: Json }
      apply_credit_chargeback: {
        Args: {
          p_disputed_amount: number
          p_reason?: string
          p_user_id: string
        }
        Returns: Json
      }
      appoint_national_leader: {
        Args: { p_country_id: string; p_user_id: string }
        Returns: Json
      }
      availability_get: { Args: Record<PropertyKey, never>; Returns: Json }
      availability_save: { Args: { p_payload: Json }; Returns: Json }
      block_user: {
        Args: { p_kind?: string; p_reason?: string; p_user_id: string }
        Returns: Json
      }
      booking_auto_complete_due: { Args: { p_limit?: number }; Returns: number }
      booking_business_state: {
        Args: { p_business_id: string }
        Returns: string
      }
      booking_cancel: {
        Args: { p_booking_id: string; p_reason?: string }
        Returns: Json
      }
      booking_client_confirm_completion: {
        Args: { p_booking_id: string }
        Returns: Json
      }
      booking_close_after_session: {
        Args: { p_booking_id: string }
        Returns: Json
      }
      booking_create: {
        Args: {
          p_customer_time_zone?: string
          p_mode: string
          p_note?: string
          p_service_id: string
          p_starts_at: string
        }
        Returns: Json
      }
      booking_decide: {
        Args: { p_booking_id: string; p_decision: string; p_reason?: string }
        Returns: Json
      }
      booking_expire_pending_payments: {
        Args: { p_limit?: number }
        Returns: number
      }
      booking_hold_for_payment: {
        Args: {
          p_customer_time_zone?: string
          p_mode: string
          p_note?: string
          p_service_id: string
          p_starts_at: string
        }
        Returns: Json
      }
      booking_housekeeping: { Args: Record<PropertyKey, never>; Returns: Json }
      booking_items: {
        Args: {
          p_booking_ids: string[]
          p_viewer: string
          p_viewer_role?: string
        }
        Returns: {
          id: string
          item: Json
          starts_at: string
        }[]
      }
      booking_list: {
        Args: {
          p_as?: string
          p_counterpart?: string
          p_cursor?: string
          p_limit?: number
          p_scope?: string
        }
        Returns: Json
      }
      booking_menu: { Args: { p_business_id: string }; Returns: Json }
      booking_notifications_write: {
        Args: { p_booking_ids: string[]; p_kinds: string[] }
        Returns: undefined
      }
      booking_refuse: {
        Args: {
          p_details?: string
          p_hint: string
          p_message: string
          p_status: number
        }
        Returns: undefined
      }
      booking_request_manual_payment: {
        Args: {
          p_booking_id: string
          p_crypto_hash?: string
          p_method: string
          p_proof_note?: string
        }
        Returns: Json
      }
      booking_request_terms: {
        Args: {
          p_mode: string
          p_service_id: string
          p_starts_at: string
          p_uid: string
        }
        Returns: {
          business_id: string
          confirmation: string
          currency: string
          price: number
          service_id: string
          session_minutes: number
          time_zone: string
        }[]
      }
      booking_reschedule: {
        Args: {
          p_booking_id: string
          p_customer_time_zone?: string
          p_mode?: string
          p_note?: string
          p_reason?: string
          p_service_id: string
          p_starts_at: string
        }
        Returns: Json
      }
      booking_settings_of: {
        Args: { p_business_id: string }
        Returns: {
          buffer_minutes: number
          business_id: string
          max_advance_days: number
          min_notice_minutes: number
          slot_step_minutes: number
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "booking_settings"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      booking_slot_candidates: {
        Args: {
          p_check_busy?: boolean
          p_from: string
          p_now?: string
          p_service_id: string
          p_to: string
        }
        Returns: {
          starts_at: string
        }[]
      }
      booking_slots_shared: {
        Args: { p_service_id: string; p_week_start: string }
        Returns: Json
      }
      business_account_blocked: {
        Args: { p_user_id: string }
        Returns: boolean
      }
      business_admin_audience: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      business_admin_audience_refresh: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      business_admin_end_plan: {
        Args: { p_org_id: string; p_reason: string }
        Returns: Json
      }
      business_admin_find_organizations: {
        Args: { p_query: string }
        Returns: Json
      }
      business_admin_grant_credits: {
        Args: { p_credits: number; p_org_id: string; p_reason: string }
        Returns: Json
      }
      business_admin_grant_plan: {
        Args: {
          p_months: number
          p_org_id: string
          p_plan_code: string
          p_reason: string
        }
        Returns: Json
      }
      business_admin_panfilo: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      business_admin_partner_queue: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      business_admin_plans: { Args: Record<PropertyKey, never>; Returns: Json }
      business_admin_queue: { Args: Record<PropertyKey, never>; Returns: Json }
      business_admin_review_credit_request: {
        Args: { p_approve: boolean; p_note?: string; p_request_id: string }
        Returns: Json
      }
      business_admin_review_offer: {
        Args: { p_decision: string; p_note?: string; p_offer_id: string }
        Returns: Json
      }
      business_admin_review_partner: {
        Args: { p_decision: string; p_note?: string; p_org_id: string }
        Returns: Json
      }
      business_admin_review_plan_request: {
        Args: { p_approve: boolean; p_note?: string; p_request_id: string }
        Returns: Json
      }
      business_admin_review_verification: {
        Args: { p_approve: boolean; p_note?: string; p_verification_id: string }
        Returns: Json
      }
      business_admin_save_credit_pack: {
        Args: {
          p_code: string
          p_credits: number
          p_is_active: boolean
          p_name: string
          p_price_cents: number
          p_sort_order: number
        }
        Returns: Json
      }
      business_admin_save_plan: {
        Args: {
          p_code: string
          p_duration_months: number
          p_featured: boolean
          p_includes_panfilo: boolean
          p_includes_talents: boolean
          p_is_active: boolean
          p_max_members: number
          p_max_open_jobs: number
          p_name: string
          p_price_cents: number
          p_sort_order: number
        }
        Returns: Json
      }
      business_admin_set_plan_ai: {
        Args: { p_ai_plan_code: string; p_plan_code: string }
        Returns: Json
      }
      business_admin_set_plan_settings: {
        Args: { p_trial_days: number; p_trial_plan_code: string }
        Returns: Json
      }
      business_admin_set_status: {
        Args: { p_org_id: string; p_reason: string; p_status: string }
        Returns: Json
      }
      business_admin_transfer_evidence: {
        Args: { p_references: string[] }
        Returns: Json
      }
      business_admin_update_setting: {
        Args: { p_key: string; p_value: Json }
        Returns: Json
      }
      business_admin_verification_detail: {
        Args: { p_verification_id: string }
        Returns: Json
      }
      business_ads_account_summary: {
        Args: { p_account_id: string; p_org_id: string }
        Returns: Json
      }
      business_ads_assert_linked_writer: {
        Args: { p_account_id: string; p_capability: string; p_org_id: string }
        Returns: undefined
      }
      business_ads_attach_creatives: {
        Args: {
          p_account_id: string
          p_campaign_id: string
          p_creative_ids: string[]
          p_expected_version: number
          p_org_id: string
        }
        Returns: Json
      }
      business_ads_billing_overview: {
        Args: { p_account_id: string; p_org_id: string }
        Returns: Json
      }
      business_ads_can_upload_creative: {
        Args: { p_account_id: string; p_org_id: string }
        Returns: boolean
      }
      business_ads_change_campaign_budget: {
        Args: {
          p_account_id: string
          p_budget_cents: number
          p_campaign_id: string
          p_expected_version: number
          p_org_id: string
        }
        Returns: Json
      }
      business_ads_get_campaign: {
        Args: { p_account_id: string; p_campaign_id: string; p_org_id: string }
        Returns: Json
      }
      business_ads_link_account: {
        Args: { p_account_id: string; p_org_id: string }
        Returns: Json
      }
      business_ads_list_ad_sets: {
        Args: { p_account_id: string; p_org_id: string }
        Returns: Json
      }
      business_ads_list_ads: {
        Args: { p_account_id: string; p_org_id: string }
        Returns: Json
      }
      business_ads_list_campaigns: {
        Args: { p_account_id: string; p_org_id: string; p_status?: string }
        Returns: Json
      }
      business_ads_list_creatives: {
        Args: { p_account_id: string; p_org_id: string }
        Returns: Json
      }
      business_ads_list_leads: {
        Args: {
          p_account_id: string
          p_limit?: number
          p_offset?: number
          p_org_id: string
        }
        Returns: Json
      }
      business_ads_list_members: {
        Args: { p_account_id: string; p_org_id: string }
        Returns: Json
      }
      business_ads_overview: { Args: { p_org_id: string }; Returns: Json }
      business_ads_promote_targets: {
        Args: { p_org_id: string }
        Returns: Json
      }
      business_ads_report: {
        Args: {
          p_account_id: string
          p_campaign_id?: string
          p_from: string
          p_org_id: string
          p_placement?: string
          p_to: string
        }
        Returns: Json
      }
      business_ads_request_verification: {
        Args: {
          p_account_id: string
          p_country_code: string
          p_legal_name: string
          p_org_id: string
          p_registration_number: string
          p_requested_level: string
          p_website_url: string
        }
        Returns: Json
      }
      business_ads_require: {
        Args: { p_org_id: string; p_perm: string }
        Returns: string
      }
      business_ads_save_campaign_draft: {
        Args: { p_account_id: string; p_draft: Json; p_org_id: string }
        Returns: Json
      }
      business_ads_save_creative: {
        Args: { p_account_id: string; p_draft: Json; p_org_id: string }
        Returns: Json
      }
      business_ads_set_campaign_paused: {
        Args: {
          p_account_id: string
          p_campaign_id: string
          p_org_id: string
          p_paused: boolean
        }
        Returns: Json
      }
      business_ads_submit_campaign: {
        Args: {
          p_account_id: string
          p_campaign_id: string
          p_expected_version: number
          p_org_id: string
        }
        Returns: Json
      }
      business_ads_unlink_account: {
        Args: { p_account_id: string; p_org_id: string }
        Returns: Json
      }
      business_ads_update_campaign: {
        Args: {
          p_account_id: string
          p_campaign_id: string
          p_draft: Json
          p_expected_version: number
          p_org_id: string
        }
        Returns: Json
      }
      business_ads_update_creative: {
        Args: {
          p_account_id: string
          p_creative_id: string
          p_draft: Json
          p_org_id: string
        }
        Returns: Json
      }
      business_ads_withdraw_campaign: {
        Args: { p_account_id: string; p_campaign_id: string; p_org_id: string }
        Returns: Json
      }
      business_ai_begin_turn: {
        Args: {
          p_estimated_input_tokens: number
          p_feature: string
          p_max_output_tokens: number
          p_model_id: string
          p_org_id: string
        }
        Returns: Json
      }
      business_ai_caps: {
        Args: { p_org_id: string }
        Returns: {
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
        SetofOptions: {
          from: "*"
          to: "ai_plans"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      business_ai_move_credits: {
        Args: {
          p_amount: number
          p_kind: string
          p_org_id: string
          p_purchase_id: string
          p_reason: string
          p_reservation_id: string
        }
        Returns: number
      }
      business_ai_release_turn: {
        Args: { p_reason?: string; p_reservation_id: string }
        Returns: Json
      }
      business_ai_return_units: {
        Args: {
          p_reason: string
          p_turn: Omit<
            Database["public"]["Tables"]["business_ai_turns"]["Row"],
            Database["public"]["Tables"]["business_ai_turns"]["ComputedFields"]
          >
          p_units: number
        }
        Returns: undefined
      }
      business_ai_settle_expired: {
        Args: { p_org_id: string }
        Returns: number
      }
      business_ai_settle_turn: {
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
      business_ai_usage_state: { Args: { p_org_id: string }; Returns: Json }
      business_ai_week: {
        Args: { p_org_id: string }
        Returns: Record<string, unknown>
      }
      business_audience_daily: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      business_audience_insights: {
        Args: { p_destination?: string; p_org_id: string }
        Returns: Json
      }
      business_audience_min_group: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      business_audience_refresh: {
        Args: { p_requested_by?: string }
        Returns: Json
      }
      business_audience_state: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      business_audit: {
        Args: {
          p_action: string
          p_actor_kind?: string
          p_metadata?: Json
          p_org_id: string
          p_target_id: string
          p_target_type: string
        }
        Returns: undefined
      }
      business_bootstrap: { Args: Record<PropertyKey, never>; Returns: Json }
      business_can: {
        Args: { p_org_id: string; p_perm: string }
        Returns: boolean
      }
      business_close_organization: { Args: { p_org_id: string }; Returns: Json }
      business_create_organization: {
        Args: {
          p_accuracy_m?: number
          p_city?: string
          p_country_code: string
          p_description?: string
          p_industry?: string
          p_latitude?: number
          p_legal_name: string
          p_located_at?: string
          p_longitude?: number
          p_name: string
          p_network_city?: string
          p_network_country?: string
          p_org_type: string
          p_size_band?: string
          p_tax_id: string
          p_website_url?: string
        }
        Returns: Json
      }
      business_credit_cancel_request: {
        Args: { p_org_id: string; p_request_id: string }
        Returns: Json
      }
      business_credit_card_reversal: {
        Args: {
          p_checkout_id: string
          p_kind: string
          p_take_back: boolean
          p_total_reversed_minor: number
        }
        Returns: Json
      }
      business_credit_purchasable: {
        Args: { p_org_id: string; p_pack_code: string }
        Returns: {
          code: string
          created_at: string
          credits: number
          currency: string
          is_active: boolean
          name: string
          price_cents: number
          sort_order: number
          updated_at: string
          updated_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "business_ai_credit_packs"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      business_credit_record_purchase: {
        Args: {
          p_amount_cents: number
          p_checkout_id: string
          p_credits: number
          p_note: string
          p_org_id: string
          p_pack_code: string
          p_pack_name: string
          p_payment_intent: string
          p_request_id: string
          p_source: string
        }
        Returns: string
      }
      business_credit_request_transfer: {
        Args: { p_org_id: string; p_pack_code: string }
        Returns: Json
      }
      business_flag: { Args: { p_key: string }; Returns: boolean }
      business_get_organization: { Args: { p_org_id: string }; Returns: Json }
      business_guide_get: { Args: Record<PropertyKey, never>; Returns: Json }
      business_guide_set: {
        Args: { p_chapter: string; p_done?: boolean; p_step: number }
        Returns: Json
      }
      business_invite_member: {
        Args: { p_email: string; p_org_id: string; p_role: string }
        Returns: Json
      }
      business_is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      business_is_listed: {
        Args: { p_deactivated_until: string; p_status: string }
        Returns: boolean
      }
      business_is_open: { Args: Record<PropertyKey, never>; Returns: boolean }
      business_is_staff: { Args: Record<PropertyKey, never>; Returns: boolean }
      business_leave_organization: { Args: { p_org_id: string }; Returns: Json }
      business_link_page: {
        Args: { p_org_id: string; p_page_id: string }
        Returns: Json
      }
      business_list_audit: {
        Args: { p_before?: number; p_limit?: number; p_org_id: string }
        Returns: Json
      }
      business_list_members: { Args: { p_org_id: string }; Returns: Json }
      business_market_add_order_note: {
        Args: { p_note: string; p_order_id: string; p_org_id: string }
        Returns: Json
      }
      business_market_can_upload: {
        Args: { p_org_id: string }
        Returns: boolean
      }
      business_market_get_listing: {
        Args: { p_item_id: string; p_org_id: string }
        Returns: Json
      }
      business_market_get_order: {
        Args: { p_order_id: string; p_org_id: string }
        Returns: Json
      }
      business_market_list_listings: {
        Args: { p_org_id: string; p_status?: string }
        Returns: Json
      }
      business_market_list_orders: {
        Args: {
          p_before?: string
          p_limit?: number
          p_open?: boolean
          p_org_id: string
          p_status?: string
        }
        Returns: Json
      }
      business_market_require: {
        Args: { p_org_id: string; p_perm: string }
        Returns: string
      }
      business_market_save_listing: {
        Args: { p_item_id: string; p_listing: Json; p_org_id: string }
        Returns: Json
      }
      business_market_set_listing_status: {
        Args: { p_item_id: string; p_org_id: string; p_status: string }
        Returns: Json
      }
      business_market_set_order_status: {
        Args: {
          p_note?: string
          p_order_id: string
          p_org_id: string
          p_status: string
          p_tracking?: string
        }
        Returns: Json
      }
      business_market_summary: { Args: { p_org_id: string }; Returns: Json }
      business_mask_tax_id: { Args: { p_tax_id: string }; Returns: string }
      business_member_role: { Args: { p_org_id: string }; Returns: string }
      business_my_pages: { Args: Record<PropertyKey, never>; Returns: Json }
      business_normalize_tax_id: {
        Args: { p_country: string; p_value: string }
        Returns: string
      }
      business_org_branding_path_ok: {
        Args: { p_org_id: string; p_url: string }
        Returns: boolean
      }
      business_org_can_brand: { Args: { p_org_id: string }; Returns: boolean }
      business_panfilo_community_pulse: {
        Args: {
          p_group_id?: string
          p_host_country?: string
          p_org_id: string
          p_origin_country?: string
        }
        Returns: Json
      }
      business_panfilo_context: { Args: { p_org_id: string }; Returns: Json }
      business_panfilo_decide_approval: {
        Args: { p_approval_id: string; p_decision: string; p_org_id: string }
        Returns: Json
      }
      business_panfilo_desk: { Args: { p_org_id: string }; Returns: Json }
      business_panfilo_execute_approved: {
        Args: { p_approval_id: string; p_org_id: string }
        Returns: Json
      }
      business_panfilo_get_case: {
        Args: { p_case_id: string; p_org_id: string }
        Returns: Json
      }
      business_panfilo_list_approvals: {
        Args: { p_org_id: string }
        Returns: Json
      }
      business_panfilo_list_cases: { Args: { p_org_id: string }; Returns: Json }
      business_panfilo_open_lead_case: {
        Args: {
          p_case_type: string
          p_destination_country?: string
          p_nationality?: string
          p_org_id: string
          p_title: string
        }
        Returns: Json
      }
      business_panfilo_queue_case_draft: {
        Args: {
          p_body: string
          p_case_id: string
          p_kind: string
          p_org_id: string
        }
        Returns: Json
      }
      business_panfilo_require: { Args: { p_org_id: string }; Returns: string }
      business_panfilo_search_regulations: {
        Args: {
          p_jurisdiction: string
          p_org_id: string
          p_query: string
          p_visa_category?: string
        }
        Returns: Json
      }
      business_panfilo_status: { Args: { p_org_id: string }; Returns: Json }
      business_partner_apply: {
        Args: { p_org_id: string; p_profile: Json }
        Returns: Json
      }
      business_partner_can_upload: {
        Args: { p_org_id: string }
        Returns: boolean
      }
      business_partner_list_offers: {
        Args: { p_org_id: string }
        Returns: Json
      }
      business_partner_offer_action: {
        Args: { p_action: string; p_offer_id: string; p_org_id: string }
        Returns: Json
      }
      business_partner_overview: { Args: { p_org_id: string }; Returns: Json }
      business_partner_save_offer: {
        Args: {
          p_offer: Json
          p_offer_id: string
          p_org_id: string
          p_submit?: boolean
        }
        Returns: Json
      }
      business_partners_require: {
        Args: { p_org_id: string; p_perm: string }
        Returns: string
      }
      business_plan_cancel_request: {
        Args: { p_org_id: string; p_request_id: string }
        Returns: Json
      }
      business_plan_card_reversal: {
        Args: {
          p_checkout_id: string
          p_kind: string
          p_total_reversed_minor: number
        }
        Returns: Json
      }
      business_plan_current: {
        Args: { p_org_id: string }
        Returns: {
          ai_plan_code: string
          code: string
          created_at: string
          currency: string
          duration_months: number
          featured: boolean
          includes_panfilo: boolean
          includes_talents: boolean
          is_active: boolean
          max_members: number
          max_open_jobs: number
          name: string
          price_cents: number
          sort_order: number
          updated_at: string
          updated_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "business_plans"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      business_plan_extend: {
        Args: {
          p_amount_cents: number
          p_checkout_id: string
          p_months: number
          p_note: string
          p_org_id: string
          p_payment_intent: string
          p_plan_code: string
          p_plan_name: string
          p_request_id: string
          p_source: string
        }
        Returns: {
          actor_id: string | null
          amount_cents: number
          checkout_id: string | null
          created_at: string
          currency: string
          duration_months: number
          id: string
          note: string | null
          organization_id: string | null
          organization_name: string
          period_end: string
          period_start: string
          plan_code: string
          plan_name: string
          request_id: string | null
          reversal_kind: string | null
          reversed_at: string | null
          source: string
          status: string
          stripe_payment_intent: string | null
        }
        SetofOptions: {
          from: "*"
          to: "business_plan_payments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      business_plan_grant_trial: {
        Args: { p_org_id: string }
        Returns: boolean
      }
      business_plan_notify: {
        Args: {
          p_body: string
          p_dedupe: string
          p_org_id: string
          p_title: string
        }
        Returns: undefined
      }
      business_plan_overview: { Args: { p_org_id: string }; Returns: Json }
      business_plan_purchasable: {
        Args: { p_org_id: string; p_plan_code: string }
        Returns: {
          ai_plan_code: string
          code: string
          created_at: string
          currency: string
          duration_months: number
          featured: boolean
          includes_panfilo: boolean
          includes_talents: boolean
          is_active: boolean
          max_members: number
          max_open_jobs: number
          name: string
          price_cents: number
          sort_order: number
          updated_at: string
          updated_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "business_plans"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      business_plan_remove_time: {
        Args: {
          p_payment: Omit<
            Database["public"]["Tables"]["business_plan_payments"]["Row"],
            Database["public"]["Tables"]["business_plan_payments"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      business_plan_request_transfer: {
        Args: { p_org_id: string; p_plan_code: string }
        Returns: Json
      }
      business_plan_require: {
        Args: { p_feature: string; p_org_id: string }
        Returns: {
          ai_plan_code: string
          code: string
          created_at: string
          currency: string
          duration_months: number
          featured: boolean
          includes_panfilo: boolean
          includes_talents: boolean
          is_active: boolean
          max_members: number
          max_open_jobs: number
          name: string
          price_cents: number
          sort_order: number
          updated_at: string
          updated_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "business_plans"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      business_plan_require_seat: {
        Args: { p_org_id: string }
        Returns: undefined
      }
      business_plan_state_json: { Args: { p_org_id: string }; Returns: Json }
      business_plan_status: { Args: { p_org_id: string }; Returns: Json }
      business_plans_daily: { Args: Record<PropertyKey, never>; Returns: Json }
      business_plans_on: { Args: Record<PropertyKey, never>; Returns: boolean }
      business_record_creation_network: {
        Args: {
          p_city: string
          p_country: string
          p_org_id: string
          p_user_id: string
        }
        Returns: undefined
      }
      business_relocation_add_note: {
        Args: { p_case_id: string; p_note: string; p_org_id: string }
        Returns: Json
      }
      business_relocation_case_json: {
        Args: {
          c: Omit<
            Database["public"]["Tables"]["organization_relocation_cases"]["Row"],
            Database["public"]["Tables"]["organization_relocation_cases"]["ComputedFields"]
          >
          p_full?: boolean
        }
        Returns: Json
      }
      business_relocation_employee_progress: {
        Args: {
          c: Omit<
            Database["public"]["Tables"]["organization_relocation_cases"]["Row"],
            Database["public"]["Tables"]["organization_relocation_cases"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      business_relocation_event: {
        Args: {
          p_actor_kind?: string
          p_case_id: string
          p_from?: string
          p_kind: string
          p_note?: string
          p_org_id: string
          p_to?: string
        }
        Returns: undefined
      }
      business_relocation_get_case: {
        Args: { p_case_id: string; p_org_id: string }
        Returns: Json
      }
      business_relocation_invite_employee: {
        Args: {
          p_case_id: string
          p_org_id: string
          p_user_id?: string
          p_username?: string
        }
        Returns: Json
      }
      business_relocation_open_from_person: {
        Args: {
          p_org_id: string
          p_user_id: string
        }
        Returns: Json
      }
      business_relocation_linked_plan: {
        Args: {
          c: Omit<
            Database["public"]["Tables"]["organization_relocation_cases"]["Row"],
            Database["public"]["Tables"]["organization_relocation_cases"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      business_relocation_list_cases: {
        Args: { p_org_id: string; p_status?: string }
        Returns: Json
      }
      business_relocation_mention_candidates: {
        Args: { p_limit?: number; p_org_id: string }
        Returns: Json
      }
      business_relocation_notify: {
        Args: {
          p_body: string
          p_dedupe: string
          p_link: string
          p_title: string
          p_user_id: string
        }
        Returns: undefined
      }
      business_relocation_require: {
        Args: { p_org_id: string; p_perm: string }
        Returns: string
      }
      business_relocation_save_case: {
        Args: { p_case: Json; p_case_id: string; p_org_id: string }
        Returns: Json
      }
      business_relocation_save_task: {
        Args: {
          p_case_id: string
          p_org_id: string
          p_task: Json
          p_task_id: string
        }
        Returns: Json
      }
      business_relocation_search_people: {
        Args: { p_limit?: number; p_org_id: string; p_query: string }
        Returns: Json
      }
      business_relocation_set_stage: {
        Args: { p_case_id: string; p_org_id: string; p_stage: string }
        Returns: Json
      }
      business_relocation_set_status: {
        Args: { p_case_id: string; p_org_id: string; p_status: string }
        Returns: Json
      }
      business_relocation_set_task_status: {
        Args: { p_org_id: string; p_status: string; p_task_id: string }
        Returns: Json
      }
      business_relocation_summary: { Args: { p_org_id: string }; Returns: Json }
      business_relocation_sync_visible_fields_from_journey: {
        Args: { p_case_id: string }
        Returns: boolean
      }
      business_relocation_text: {
        Args: { p_max: number; p_message: string; p_min: number; p_value: Json }
        Returns: string
      }
      business_relocation_unlink_employee: {
        Args: { p_case_id: string; p_org_id: string }
        Returns: Json
      }
      business_request_verification: {
        Args: {
          p_legal_name: string
          p_org_id: string
          p_registration_number: string
          p_website_url: string
        }
        Returns: Json
      }
      business_require: {
        Args: { p_org_id: string; p_perm: string }
        Returns: string
      }
      business_require_staff: {
        Args: { p_admin?: boolean }
        Returns: undefined
      }
      business_respond_invitation: {
        Args: { p_accept: boolean; p_invitation_id: string }
        Returns: Json
      }
      business_reveal_tax_id: { Args: { p_org_id: string }; Returns: Json }
      business_revoke_invitation: {
        Args: { p_invitation_id: string; p_org_id: string }
        Returns: Json
      }
      business_role_allows: {
        Args: { p_perm: string; p_role: string }
        Returns: boolean
      }
      business_set_accessibility: { Args: { p_prefs: Json }; Returns: Json }
      business_set_member_role: {
        Args: { p_org_id: string; p_role: string; p_user_id: string }
        Returns: Json
      }
      business_set_org_branding: {
        Args: { p_cover_url: string; p_logo_url: string; p_org_id: string }
        Returns: Json
      }
      business_set_preferences: {
        Args: { p_language?: string; p_theme?: string }
        Returns: Json
      }
      business_setting_int: {
        Args: { p_default: number; p_key: string; p_max: number; p_min: number }
        Returns: number
      }
      business_talent_add_note: {
        Args: { p_application_id: string; p_body: string; p_org_id: string }
        Returns: Json
      }
      business_talent_application_profile: {
        Args: {
          p_application_id: string
          p_current?: boolean
          p_org_id: string
        }
        Returns: Json
      }
      business_talent_cancel_interview: {
        Args: { p_interview_id: string; p_org_id: string }
        Returns: Json
      }
      business_talent_cv_key: {
        Args: { p_application_id: string; p_org_id: string }
        Returns: string
      }
      business_talent_get_application: {
        Args: { p_application_id: string; p_org_id: string }
        Returns: Json
      }
      business_talent_get_job: {
        Args: { p_job_id: string; p_org_id: string }
        Returns: Json
      }
      business_talent_list_applications: {
        Args: { p_job_id?: string; p_org_id: string; p_stage?: string }
        Returns: Json
      }
      business_talent_list_jobs: { Args: { p_org_id: string }; Returns: Json }
      business_talent_move_application: {
        Args: { p_application_id: string; p_org_id: string; p_stage: string }
        Returns: Json
      }
      business_talent_require: {
        Args: { p_org_id: string; p_perm: string }
        Returns: string
      }
      business_talent_save_job: {
        Args: {
          p_city?: string
          p_closes_at?: string
          p_country_code: string
          p_description: string
          p_details?: Json
          p_employment_type: string
          p_job_id: string
          p_org_id: string
          p_relocation_support?: boolean
          p_salary_currency?: string
          p_salary_max?: number
          p_salary_min?: number
          p_salary_period?: string
          p_title: string
          p_visa_sponsorship?: boolean
          p_workplace: string
        }
        Returns: Json
      }
      business_talent_schedule_interview: {
        Args: {
          p_application_id: string
          p_details?: string
          p_duration_minutes: number
          p_mode: string
          p_org_id: string
          p_scheduled_at: string
        }
        Returns: Json
      }
      business_talent_search: {
        Args: {
          p_before_id?: string
          p_before_updated?: string
          p_country?: string
          p_language?: string
          p_limit?: number
          p_org_id: string
          p_query?: string
          p_relocation?: boolean
          p_target?: string
        }
        Returns: Json
      }
      business_talent_set_job_status: {
        Args: { p_job_id: string; p_org_id: string; p_status: string }
        Returns: Json
      }
      business_talent_summary: { Args: { p_org_id: string }; Returns: Json }
      business_talent_view_profile: {
        Args: { p_org_id: string; p_profile_id: string }
        Returns: Json
      }
      business_talents_require: { Args: { p_org_id: string }; Returns: string }
      business_tax_id_valid: {
        Args: { p_country: string; p_tax_id: string }
        Returns: boolean
      }
      business_update_organization: {
        Args: {
          p_city?: string
          p_description?: string
          p_industry?: string
          p_legal_name: string
          p_name: string
          p_org_id: string
          p_org_type: string
          p_size_band?: string
          p_website_url?: string
        }
        Returns: Json
      }
      business_update_tax_id: {
        Args: { p_country_code: string; p_org_id: string; p_tax_id: string }
        Returns: Json
      }
      business_validate_profile: {
        Args: {
          p_city: string
          p_description: string
          p_industry: string
          p_name: string
          p_org_type: string
          p_size_band: string
          p_website_url: string
        }
        Returns: undefined
      }
      business_website_valid: { Args: { p_url: string }; Returns: boolean }
      cancel_my_registration: {
        Args: { p_registration_id: string }
        Returns: Json
      }
      chat_broadcast_emit: {
        Args: {
          p_row: Json
          p_schema: string
          p_table: string
          p_topic: string
        }
        Returns: undefined
      }
      chat_broadcast_topic_id: {
        Args: { p_prefix: string; p_topic: string }
        Returns: string
      }
      chat_group_messages_after: {
        Args: {
          p_after: number
          p_group_id: string
          p_limit?: number
          p_until?: number
        }
        Returns: Json[]
      }
      chat_next_sequence: { Args: { p_key: string }; Returns: number }
      chat_pair_messages_after: {
        Args: {
          p_after: number
          p_limit?: number
          p_other: string
          p_until?: number
        }
        Returns: Json[]
      }
      checkin_participant: {
        Args: { p_code?: string; p_registration_id: string }
        Returns: Json
      }
      claim_free_coins: { Args: Record<PropertyKey, never>; Returns: Json }
      cleanup_expired_polls: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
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
      community_context: { Args: Record<PropertyKey, never>; Returns: Json }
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
      community_help_my_participation: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      community_help_my_requests: {
        Args: Record<PropertyKey, never>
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
      community_role: { Args: Record<PropertyKey, never>; Returns: string }
      community_role_grants: {
        Args: { p_permission: string; p_role: string }
        Returns: boolean
      }
      community_scope_city_key: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      community_scope_country: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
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
      complete_credit_purchase: {
        Args: {
          p_package_id: string
          p_stripe_session_id: string
          p_user_id: string
        }
        Returns: Json
      }
      configure_platform_table_security: {
        Args: { enable_rls_by_default?: boolean; target_table: unknown }
        Returns: undefined
      }
      console_list_people: {
        Args: {
          p_page?: number
          p_page_size?: number
          p_search?: string
          p_status?: string
        }
        Returns: Json
      }
      consume_ai_usage: { Args: { p_feature: string }; Returns: Json }
      content_quality_prefs_valid: { Args: { p: Json }; Returns: boolean }
      create_booking_reminders: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      create_journey_document_reminders: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      create_pending_credit_purchase: {
        Args: { p_package_id: string; p_stripe_session_id: string }
        Returns: Json
      }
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
      current_user_id: { Args: Record<PropertyKey, never>; Returns: string }
      dating_discover: {
        Args: { p_limit?: number; p_offset?: number }
        Returns: Json
      }
      dating_matches: { Args: Record<PropertyKey, never>; Returns: Json }
      deduct_ai_credits: { Args: { p_feature: string }; Returns: Json }
      delete_expired_topics: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      delete_expired_turism_post: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      delete_poll: { Args: { p_poll_id: string }; Returns: Json }
      dispatch_notification_email: {
        Args: { p_notification_id: string }
        Returns: undefined
      }
      dispatch_pending_notification_emails: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      employee_close_shift: { Args: Record<PropertyKey, never>; Returns: Json }
      employee_open_shift: { Args: Record<PropertyKey, never>; Returns: Json }
      engagement_prune: { Args: { p_limit?: number }; Returns: Json }
      engagement_try_timestamptz: { Args: { p_value: string }; Returns: string }
      event_notification_params: { Args: { p_event_id: string }; Returns: Json }
      expire_credit_purchase: {
        Args: { p_stripe_session_id: string }
        Returns: Json
      }
      feed_follower_count: {
        Args: { p_cap?: number; p_id: string; p_source: string }
        Returns: number
      }
      feed_follower_page: {
        Args: {
          p_after: string
          p_id: string
          p_limit?: number
          p_source: string
        }
        Returns: string[]
      }
      feed_home_archive: {
        Args: {
          p_before?: string
          p_before_id?: string
          p_exclude?: string[]
          p_limit?: number
        }
        Returns: Json
      }
      feed_hydrate_posts: { Args: { p_ids: string[] }; Returns: Json }
      feed_page_overlay:
        | {
            Args: { p_author_ids: string[]; p_post_ids: string[] }
            Returns: Json
          }
        | {
            Args: {
              p_author_ids: string[]
              p_journey_ids: string[]
              p_post_ids: string[]
            }
            Returns: Json
          }
      feed_pool_posts: { Args: { p_limit?: number }; Returns: Json }
      feed_pool_shorts_viral: { Args: { p_limit?: number }; Returns: Json }
      feed_pool_stories: { Args: { p_limit?: number }; Returns: Json }
      feed_posts_since: { Args: { p_after: string }; Returns: Json }
      feed_ranker_settings: { Args: Record<PropertyKey, never>; Returns: Json }
      feed_viewer_overlay: {
        Args: {
          p_author_ids: string[]
          p_post_ids: string[]
          p_rank_limit?: number
          p_story_rank_limit?: number
        }
        Returns: Json
      }
      feed_viewer_vector: { Args: Record<PropertyKey, never>; Returns: Json }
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
      fin_can_manage: { Args: Record<PropertyKey, never>; Returns: boolean }
      fin_can_moderate: { Args: Record<PropertyKey, never>; Returns: boolean }
      fin_can_view: { Args: Record<PropertyKey, never>; Returns: boolean }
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
      fin_crypto_address_ok: {
        Args: { p_address: string; p_kind: string }
        Returns: boolean
      }
      fin_crypto_authorize: { Args: { p_security_code: string }; Returns: Json }
      fin_current_period_id: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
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
        Args: Record<PropertyKey, never>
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
      fin_is_ceo: { Args: Record<PropertyKey, never>; Returns: boolean }
      fin_list_pay_assets: {
        Args: Record<PropertyKey, never>
        Returns: {
          id: string
          is_active: boolean
          name: string
          sort_order: number
          symbol: string
        }[]
      }
      fin_list_pay_networks: {
        Args: Record<PropertyKey, never>
        Returns: {
          address: string
          asset_id: string
          chain_kind: string
          id: string
          is_active: boolean
          name: string
          qr_asset: string
          sort_order: number
        }[]
      }
      fin_log_payment_instructions_shown: {
        Args: { p_bank_account_id: string }
        Returns: undefined
      }
      fin_my_payment_references: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      fin_my_rank: { Args: Record<PropertyKey, never>; Returns: number }
      fin_payment_reference_open: {
        Args: { p_reference: string; p_user_id: string }
        Returns: boolean
      }
      fin_pending_approval_modules: {
        Args: Record<PropertyKey, never>
        Returns: {
          module: string
          pending_count: number
        }[]
      }
      fin_process_recurring_billing: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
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
      fin_ads_revenue_summary: {
        Args: { p_from?: string; p_to?: string }
        Returns: Json
      }
      fin_ads_revenue_timeseries: {
        Args: { p_bucket?: string; p_from: string; p_to: string }
        Returns: {
          bucket: string
          spend_count: number
          spend_usd: number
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
      fin_set_crypto_asset_active: {
        Args: { p_active: boolean; p_id: string; p_security_code: string }
        Returns: Json
      }
      fin_set_crypto_network_active: {
        Args: { p_active: boolean; p_id: string; p_security_code: string }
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
      fin_upsert_crypto_asset: {
        Args: {
          p_id: string
          p_name: string
          p_security_code: string
          p_symbol: string
        }
        Returns: Json
      }
      fin_upsert_crypto_network: {
        Args: {
          p_address: string
          p_asset_id: string
          p_chain_kind: string
          p_id: string
          p_name: string
          p_qr_asset: string
          p_security_code: string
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
      first_visit_guide_chapters: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      first_visit_guide_get: { Args: Record<PropertyKey, never>; Returns: Json }
      first_visit_guide_scoped: {
        Args: { p_prefix: string; p_state: Json }
        Returns: Json
      }
      first_visit_guide_set: {
        Args: { p_chapter: string; p_done?: boolean; p_step: number }
        Returns: Json
      }
      follow_organization: { Args: { p_org_id: string }; Returns: Json }
      follow_user: { Args: { p_user_id: string }; Returns: Json }
      fulfill_gps_demand: {
        Args: { p_accuracy?: number; p_latitude: number; p_longitude: number }
        Returns: Json
      }
      fulfill_photo_demand: {
        Args: { p_avatar_url: string; p_evidence_path: string }
        Returns: Json
      }
      generate_business_public_id: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      geo_country_code_for_name: { Args: { p_name: string }; Returns: string }
      geo_country_code_in_name: { Args: { p_name: string }; Returns: string }
      geo_resolve_place: {
        Args: {
          p_city: string
          p_city_changed: boolean
          p_city_id: number
          p_city_id_changed: boolean
          p_code: string
          p_code_changed: boolean
          p_continent: string
          p_name: string
          p_name_changed: boolean
        }
        Returns: Record<string, unknown>
      }
      get_cached_business_suggestions: {
        Args: { p_business_id: string }
        Returns: Json
      }
      get_cached_feed_page: {
        Args: { p_page?: number; p_turismo_cursor?: string }
        Returns: Json
      }
      get_cached_profile_view: { Args: { p_profile_id: string }; Returns: Json }
      get_cached_short_context: { Args: { p_short_id: string }; Returns: Json }
      get_cached_short_hub: {
        Args: { p_semantic?: Json; p_short_id: string }
        Returns: Json
      }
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
      get_pin_map_avatars: {
        Args: {
          p_east: number
          p_north: number
          p_south: number
          p_west: number
        }
        Returns: {
          author_avatar_url: string
          author_name: string
          author_username: string
          bubble_pin_id: string
          bubble_text: string
          color: string
          icon: string
          latitude: number
          longitude: number
          placed: boolean
          updated_at: string
          user_id: string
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
          media_url: string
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
      group_content_page: {
        Args: {
          p_before?: string
          p_before_id?: string
          p_group_id: string
          p_limit?: number
        }
        Returns: {
          author_avatar: string
          author_id: string
          author_name: string
          comments_count: number
          content: string
          created_at: string
          id: string
          image_url: string
          title: string
          youtube_url: string
        }[]
      }
      group_topic_message_counts: {
        Args: { p_group_id: string }
        Returns: {
          message_count: number
          topic_id: string
        }[]
      }
      has_pending_compliance: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      himmih_business_section_allowed: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      himmih_business_section_refuse_own: {
        Args: {
          p_ad_account_id: string
          p_org_id: string
          p_requested_by: string
        }
        Returns: undefined
      }
      html_escape: { Args: { p: string }; Returns: string }
      hub_add_client_note: {
        Args: { p_body: string; p_client_id: string }
        Returns: Json
      }
      hub_analytics: { Args: Record<PropertyKey, never>; Returns: Json }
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
      hub_finance_summary: { Args: Record<PropertyKey, never>; Returns: Json }
      hub_overview: { Args: Record<PropertyKey, never>; Returns: Json }
      hub_owned_business_id: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      hub_require_business: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      hub_set_client_stage: {
        Args: { p_client_id: string; p_stage: string }
        Returns: Json
      }
      immigration_assessment_get: { Args: { p_id?: string }; Returns: Json }
      immigration_assessment_record: {
        Args: {
          p_assessment: string
          p_issued_at_ms: number
          p_signature: string
        }
        Returns: Json
      }
      immitrip_entitlements: { Args: Record<PropertyKey, never>; Returns: Json }
      immitrip_stage_valid: { Args: { p_stage: string }; Returns: boolean }
      immitrip_text: {
        Args: { p_max: number; p_min: number; p_value: Json; p_what: string }
        Returns: string
      }
      increment_turismo_reactions: {
        Args: { post_id: string }
        Returns: undefined
      }
      increment_turismo_views: { Args: { post_id: string }; Returns: undefined }
      is_active_specialist: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      is_active_worker: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_admin_role: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_platform_leader: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_supported_time_zone: {
        Args: { p_time_zone: string }
        Returns: boolean
      }
      journey_arrival_checklist_list: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      journey_arrival_checklist_set: {
        Args: { p_completed?: boolean; p_step: string }
        Returns: Json
      }
      journey_audit_write: {
        Args: {
          p_action: string
          p_actor: string
          p_details?: Json
          p_entity: string
          p_entity_id?: string
        }
        Returns: string
      }
      journey_budget_item_upsert: {
        Args: { p_actor?: string; p_item: Json }
        Returns: Json
      }
      journey_dependent_remove: { Args: { p_id: string }; Returns: Json }
      journey_dependent_upsert: { Args: { p_payload: Json }; Returns: Json }
      journey_dependents_list: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      journey_document_validate: {
        Args: { p_actor?: string; p_document_id: string }
        Returns: Json
      }
      journey_milestone_upsert: {
        Args: { p_actor?: string; p_milestone: Json }
        Returns: Json
      }
      journey_plan_upsert: {
        Args: { p_actor?: string; p_plan: Json }
        Returns: Json
      }
      journey_record_ai_review: {
        Args: {
          p_document_id: string
          p_issued_at_ms: number
          p_review: string
          p_signature: string
          p_storage_key: string
        }
        Returns: Json
      }
      journey_seed_post_arrival_plan: {
        Args: { p_horizon?: string }
        Returns: Json
      }
      journey_task_upsert: {
        Args: { p_actor?: string; p_task: Json }
        Returns: Json
      }
      journey_viewer_state: { Args: { p_ids: string[] }; Returns: Json }
      legal_seller_public: {
        Args: Record<PropertyKey, never>
        Returns: {
          company_name: string
          governing_law: string
          registered_office: string
          registration_number: string
        }[]
      }
      legal_seller_save: {
        Args: {
          p_company_name: string
          p_governing_law: string
          p_registered_office: string
          p_registration_number: string
        }
        Returns: undefined
      }
      list_accompanying: {
        Args: { p_limit?: number; p_offset?: number; p_user_id: string }
        Returns: Json
      }
      list_companions: {
        Args: { p_limit?: number; p_offset?: number; p_user_id: string }
        Returns: Json
      }
      list_geo_pin_comments: {
        Args: { p_limit?: number; p_pin_id: string }
        Returns: {
          author_avatar_url: string
          author_name: string
          author_username: string
          body: string
          created_at: string
          id: string
          pin_id: string
          user_id: string
        }[]
      }
      list_saved_collections: {
        Args: Record<PropertyKey, never>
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
      mark_event_no_shows: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      mark_no_show: { Args: { p_registration_id: string }; Returns: Json }
      market_browse: {
        Args: {
          p_condition?: string
          p_kind?: string
          p_limit?: number
          p_offset?: number
          p_sort?: string
          p_subcategory?: string
        }
        Returns: Json
      }
      market_db_category: { Args: { p_subcategory: string }; Returns: string }
      market_get_item: { Args: { p_item_id: string }; Returns: Json }
      market_image_allowed: {
        Args: { p_image: string; p_org_id: string }
        Returns: boolean
      }
      market_items_by_ids: { Args: { p_ids: string[] }; Returns: Json }
      market_listing_json: {
        Args: {
          m: Omit<
            Database["public"]["Tables"]["market_items"]["Row"],
            Database["public"]["Tables"]["market_items"]["ComputedFields"]
          >
          o: Omit<
            Database["public"]["Tables"]["organizations"]["Row"],
            Database["public"]["Tables"]["organizations"]["ComputedFields"]
          >
          p_full?: boolean
        }
        Returns: Json
      }
      market_my_purchases: { Args: Record<PropertyKey, never>; Returns: Json }
      market_notify: {
        Args: {
          p_body: string
          p_dedupe: string
          p_link: string
          p_title: string
          p_user_id: string
        }
        Returns: undefined
      }
      market_order_event: {
        Args: {
          p_actor_kind?: string
          p_from?: string
          p_kind: string
          p_note?: string
          p_org_id: string
          p_purchase_id: string
          p_to?: string
        }
        Returns: undefined
      }
      market_order_json: {
        Args: {
          p: Omit<
            Database["public"]["Tables"]["market_purchases"]["Row"],
            Database["public"]["Tables"]["market_purchases"]["ComputedFields"]
          >
          p_private: boolean
        }
        Returns: Json
      }
      market_org_owner: { Args: { p_org_id: string }; Returns: string }
      market_preset_images: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      market_shipping_options_valid: { Args: { p: Json }; Returns: boolean }
      market_subcategory_valid: { Args: { p: string }; Returns: boolean }
      market_text: {
        Args: { p_max: number; p_message: string; p_min: number; p_value: Json }
        Returns: string
      }
      member_companions_count: { Args: { p_user_id: string }; Returns: number }
      member_join_group: { Args: { p_group_id: string }; Returns: Json }
      member_leave_group: { Args: { p_group_id: string }; Returns: Json }
      member_save_item: {
        Args: { p_item_id: string; p_item_type: string }
        Returns: Json
      }
      member_unsave_item: {
        Args: { p_item_id: string; p_item_type: string }
        Returns: Json
      }
      mentoring_booking_facts: {
        Args: { p_booking_id: string }
        Returns: {
          booking_id: string
          booking_status: string
          business_id: string
          client_id: string
          duration_minutes: number
          eligible: boolean
          ends_at: string
          mentor_id: string
          starts_at: string
          time_zone: string
        }[]
      }
      mentoring_claim_fields: { Args: { p_session_id: string }; Returns: Json }
      mentoring_close_claim: {
        Args: { p_lease_seconds: number; p_limit: number }
        Returns: Json
      }
      mentoring_close_record: {
        Args: { p_lease: string; p_ok: boolean; p_session_id: string }
        Returns: undefined
      }
      mentoring_join_ticket: { Args: { p_booking_id: string }; Returns: Json }
      mentoring_mark_joined: {
        Args: { p_booking_id: string }
        Returns: boolean
      }
      mentoring_materialize_due: {
        Args: {
          p_business_ids: string[]
          p_horizon_hours: number
          p_limit: number
        }
        Returns: number
      }
      mentoring_on_demand_claim: {
        Args: {
          p_booking_id: string
          p_lease_seconds: number
          p_user_id: string
        }
        Returns: Json
      }
      mentoring_presence_ping: { Args: { p_booking_id: string }; Returns: Json }
      mentoring_provider_health_record: {
        Args: { p_code: string; p_ok: boolean }
        Returns: boolean
      }
      mentoring_provision_claim: {
        Args: { p_lease_seconds: number; p_limit: number }
        Returns: Json
      }
      mentoring_provision_fail: {
        Args: {
          p_code: string
          p_lease: string
          p_retry_after_seconds: number
          p_session_id: string
          p_terminal: boolean
        }
        Returns: undefined
      }
      mentoring_provision_record: {
        Args: {
          p_lease: string
          p_meeting_id: string
          p_participant_id: string
          p_release_lease?: boolean
          p_role: string
          p_session_id: string
          p_token_sealed: string
        }
        Returns: boolean
      }
      mentoring_refuse: {
        Args: { p_hint: string; p_message: string; p_status: number }
        Returns: undefined
      }
      mentoring_specialist_presence_ok: {
        Args: { p_booking_id: string }
        Returns: boolean
      }
      mentoring_upcoming: { Args: Record<PropertyKey, never>; Returns: Json }
      messages_inbox: {
        Args: Record<PropertyKey, never>
        Returns: {
          business_id: string
          last_message: string
          last_message_at: string
          other_id: string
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
      my_blocked_users: { Args: Record<PropertyKey, never>; Returns: Json }
      my_event_qr: { Args: { p_event_id: string }; Returns: Json }
      normalize_person_name: { Args: { raw: string }; Returns: string }
      notice_payment_decision: {
        Args: {
          p_decision: string
          p_detail: string
          p_kind: string
          p_note: string
          p_reference: string
          p_subject: string
        }
        Returns: {
          content: string
          title: string
          type: string
        }[]
      }
      notice_payment_receipt: {
        Args: {
          p_amount_label: string
          p_product: string
          p_purpose: string
          p_reference: string
        }
        Returns: {
          content: string
          link_path: string
          title: string
          type: string
        }[]
      }
      notification_broadcast_user: {
        Args: { p_topic: string }
        Returns: string
      }
      notification_categories: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      notification_category: { Args: { p_type: string }; Returns: string }
      notification_preferences_get: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      notification_preferences_set: {
        Args: { p_email: boolean; p_muted?: string[]; p_push: boolean }
        Returns: Json
      }
      notification_wanted: {
        Args: { p_channel: string; p_type: string; p_user: string }
        Returns: boolean
      }
      notify_new_follow: {
        Args: { p_follower_id: string; p_target_id: string }
        Returns: undefined
      }
      notify_payment_decision: {
        Args: {
          p_decision: string
          p_dedupe: string
          p_detail: string
          p_kind: string
          p_link: string
          p_note: string
          p_reference: string
          p_subject: string
          p_user: string
        }
        Returns: undefined
      }
      notify_payment_receipt: {
        Args: {
          p_amount_label: string
          p_dedupe: string
          p_product: string
          p_purpose: string
          p_reference: string
          p_user: string
        }
        Returns: undefined
      }
      official_sources_admin_upsert: { Args: { p_source: Json }; Returns: Json }
      org_public_page: {
        Args: {
          p_offset?: number
          p_org_id: string
          p_query?: string
          p_subcategory?: string
        }
        Returns: Json
      }
      panfilo_account_language: { Args: { p_user_id: string }; Returns: string }
      panfilo_adjustment_ask: {
        Args: {
          p_other_times?: boolean
          p_quote_id: string
          p_target_minutes?: number
          p_target_price?: number
        }
        Returns: Json
      }
      panfilo_adjustment_keep: {
        Args: { p_recipient_id: string }
        Returns: Json
      }
      panfilo_case_candidates: {
        Args: { p_business_ids: string[]; p_case_type: string }
        Returns: Json
      }
      panfilo_decide_approval: {
        Args: { p_approval_id: string; p_decision: string }
        Returns: Json
      }
      panfilo_ensure_business_tenant: {
        Args: { p_org_id: string }
        Returns: Json
      }
      panfilo_ensure_personal_case: {
        Args: {
          p_case_type?: string
          p_destination_country?: string
          p_nationality?: string
          p_title?: string
          p_visa_category?: string
        }
        Returns: Json
      }
      panfilo_execute_approved_tool: {
        Args: { p_approval_id: string }
        Returns: Json
      }
      panfilo_housekeeping: { Args: Record<PropertyKey, never>; Returns: Json }
      panfilo_inbox: {
        Args: { p_cursor?: string; p_limit?: number; p_view: string }
        Returns: Json
      }
      panfilo_inbox_item: {
        Args: { p_recipient_id: string; p_with_brief: boolean }
        Returns: Json
      }
      panfilo_is_tenant_member: { Args: { p_tenant: string }; Returns: boolean }
      panfilo_member_case_view: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      panfilo_mode_intro_queue: {
        Args: { p_send_at?: string }
        Returns: number
      }
      panfilo_mode_open_queue: { Args: { p_send_at?: string }; Returns: number }
      panfilo_mode_set: { Args: { p_payload: Json }; Returns: Json }
      panfilo_mode_state: { Args: Record<PropertyKey, never>; Returns: Json }
      panfilo_mode_state_of: { Args: { p_business_id: string }; Returns: Json }
      panfilo_negotiation_open: {
        Args: { p_business_id: string }
        Returns: boolean
      }
      panfilo_notifications_write: {
        Args: {
          p_kinds: string[]
          p_recipient_ids: string[]
          p_request_ids: string[]
        }
        Returns: number
      }
      panfilo_page_answers: {
        Args: { p_business_id: string }
        Returns: boolean
      }
      panfilo_queue_member_action: {
        Args: { p_payload: Json; p_summary: string; p_tool: string }
        Returns: Json
      }
      panfilo_quote_accept: {
        Args: {
          p_customer_time_zone?: string
          p_quote_id: string
          p_starts_at: string
        }
        Returns: Json
      }
      panfilo_quote_send: {
        Args: { p_recipient_id: string; p_terms: Json }
        Returns: Json
      }
      panfilo_quote_terms: {
        Args: { p_quote_id: string; p_starts_at: string }
        Returns: Json
      }
      panfilo_recipient_decline: {
        Args: { p_block?: boolean; p_reason: string; p_recipient_id: string }
        Returns: Json
      }
      panfilo_recipient_languages: {
        Args: { p_business_ids: string[]; p_case_type: string }
        Returns: string[]
      }
      panfilo_recipients_decline_open: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      panfilo_request_attach_documents: {
        Args: { p_document_ids: string[]; p_request_id: string }
        Returns: Json
      }
      panfilo_request_close: {
        Args: {
          p_actor_id: string
          p_actor_kind: string
          p_request_id: string
          p_status: string
        }
        Returns: undefined
      }
      panfilo_request_create: { Args: { p_payload: Json }; Returns: Json }
      panfilo_request_documents_list: {
        Args: { p_request_id: string }
        Returns: Json
      }
      panfilo_request_open: { Args: { p_recipient_id: string }; Returns: Json }
      panfilo_request_report: {
        Args: { p_reason: string; p_recipient_id: string }
        Returns: undefined
      }
      panfilo_request_texts_add: {
        Args: { p_request_id: string; p_texts: Json }
        Returns: number
      }
      panfilo_request_withdraw: {
        Args: { p_request_id: string }
        Returns: Json
      }
      panfilo_requests_erase_mine: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      panfilo_requests_export_mine: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      panfilo_requests_mine: {
        Args: { p_limit?: number; p_request_id?: string }
        Returns: Json
      }
      panfilo_requests_of: {
        Args: {
          p_limit: number
          p_member_id: string
          p_owner_ids: boolean
          p_request_id: string
        }
        Returns: Json
      }
      panfilo_slot_candidates: {
        Args: {
          p_business_id: string
          p_from: string
          p_minutes: number
          p_now?: string
          p_to: string
        }
        Returns: {
          starts_at: string
        }[]
      }
      panfilo_slots: {
        Args: { p_from: string; p_minutes: number; p_to: string }
        Returns: Json
      }
      panfilo_specialist_eligible: {
        Args: {
          p_business_id: string
          p_case_type: string
          p_member_id: string
        }
        Returns: boolean
      }
      panfilo_text_ok: {
        Args: { p: string; p_max: number; p_min: number }
        Returns: boolean
      }
      panfilo_time_fits_agenda: {
        Args: {
          p_business_id: string
          p_minutes: number
          p_now?: string
          p_starts_at: string
        }
        Returns: boolean
      }
      partner_codes: {
        Args: { p_max: number; p_min: number; p_value: Json }
        Returns: string[]
      }
      partner_offer_json: {
        Args: {
          o: Omit<
            Database["public"]["Tables"]["partner_offers"]["Row"],
            Database["public"]["Tables"]["partner_offers"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      partner_text: {
        Args: { p_max: number; p_message: string; p_min: number; p_value: Json }
        Returns: string
      }
      paths_admin_classify_pending_shorts: {
        Args: { p_limit?: number }
        Returns: Json
      }
      paths_admin_content_coverage: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      paths_admin_distance_to_high: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      paths_admin_funnel: { Args: { p_days?: number }; Returns: Json }
      paths_admin_guard: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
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
      paths_caption_terms: {
        Args: { p_exclude?: string[]; p_text: string }
        Returns: string[]
      }
      paths_classify_pending: { Args: { p_limit?: number }; Returns: number }
      paths_classify_post: {
        Args: { p_force?: boolean; p_post_id: string }
        Returns: undefined
      }
      paths_classify_short: {
        Args: { p_force?: boolean; p_short_id: string }
        Returns: undefined
      }
      paths_clean_hashtags: {
        Args: { p_required?: boolean; p_tags: string[] }
        Returns: string[]
      }
      paths_clean_route_phrase: {
        Args: { p_phrase: string; p_required?: boolean }
        Returns: string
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
      paths_get_config: { Args: Record<PropertyKey, never>; Returns: Json }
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
      paths_match_for_tags: {
        Args: {
          p_country_id: string
          p_industry: string
          p_intent_types: string[]
        }
        Returns: Json
      }
      paths_my_state: { Args: Record<PropertyKey, never>; Returns: Json }
      paths_normalize_text: { Args: { p_text: string }; Returns: string }
      paths_parse_route: { Args: { p_phrase: string }; Returns: Json }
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
      paths_resolve_country: { Args: { p_value: string }; Returns: string }
      paths_set_state: {
        Args: { p_path_id: string; p_status: string }
        Returns: Json
      }
      payment_admin_begin_refund: {
        Args: {
          p_amount_minor: number
          p_checkout_id: string
          p_code: string
          p_credits_action: string
          p_reason: string
        }
        Returns: Json
      }
      payment_admin_get: {
        Args: { p_admin_only?: boolean; p_checkout_id: string }
        Returns: Json
      }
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
      payment_admin_state: { Args: Record<PropertyKey, never>; Returns: Json }
      payment_apply_payment_intent: {
        Args: {
          p_amount_total: number
          p_currency: string
          p_intent_status: string
          p_livemode: boolean
          p_metadata_ok?: boolean
          p_payment_status: string
          p_provider_payment_intent: string
        }
        Returns: Json
      }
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
      payment_attach_payment_intent: {
        Args: { p_checkout_id: string; p_payment_intent: string }
        Returns: Json
      }
      payment_attach_session: {
        Args: {
          p_checkout_id: string
          p_checkout_url: string
          p_session_id: string
        }
        Returns: Json
      }
      payment_begin_business_checkout: {
        Args: {
          p_code: string
          p_livemode?: boolean
          p_org_id: string
          p_purpose: string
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
      payment_begin_service_booking_checkout: {
        Args: { p_booking_id: string; p_livemode?: boolean }
        Returns: Json
      }
      payment_card_catalog: {
        Args: { p_ad_account_id?: string; p_purpose: string }
        Returns: Json
      }
      payment_card_catalog_business: {
        Args: { p_org_id: string; p_purpose: string }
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
      payment_card_gate_business: {
        Args: { p_code: string; p_org_id: string; p_purpose: string }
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
      payment_fulfill_service_booking: {
        Args: {
          c: Omit<
            Database["public"]["Tables"]["payment_checkouts"]["Row"],
            Database["public"]["Tables"]["payment_checkouts"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      payment_grant_included_credits: {
        Args: {
          p_plan: Omit<
            Database["public"]["Tables"]["ai_plans"]["Row"],
            Database["public"]["Tables"]["ai_plans"]["ComputedFields"]
          >
          p_reason: string
          p_user_id: string
        }
        Returns: number
      }
      payment_is_currency_list: { Args: { p_list: string[] }; Returns: boolean }
      payment_minor_units: { Args: { p_currency: string }; Returns: number }
      payment_my_card_subscription: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      payment_my_checkout: { Args: { p_checkout_id: string }; Returns: Json }
      payment_notify_admins: {
        Args: { p_body: string; p_kind: string; p_ref: string; p_title: string }
        Returns: undefined
      }
      payment_provider_subscription_for_user: {
        Args: { p_user_id: string }
        Returns: Json
      }
      payment_purge_events: { Args: { p_keep?: string }; Returns: number }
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
      person_name_title_word: {
        Args: { is_first: boolean; word: string }
        Returns: string
      }
      person_name_upper_first: { Args: { value: string }; Returns: string }
      platform_check_security_code: {
        Args: { p_code: string; p_key: string }
        Returns: string
      }
      platform_sso_issue: {
        Args: { p_audience: string; p_challenge: string; p_code_hash: string }
        Returns: Json
      }
      platform_sso_redeem: {
        Args: {
          p_audience: string
          p_code_hash: string
          p_verifier_challenge: string
        }
        Returns: Json
      }
      platform_text_limit_for_column: {
        Args: { column_name: string }
        Returns: number
      }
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
      public_ad_inventory: { Args: Record<PropertyKey, never>; Returns: Json }
      public_blog_post: { Args: { p_slug: string }; Returns: Json }
      public_business_profile: { Args: { p_id: string }; Returns: Json }
      public_event: { Args: { p_id: string }; Returns: Json }
      public_feed_ads: {
        Args: Record<PropertyKey, never>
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
      public_reference_geo: { Args: Record<PropertyKey, never>; Returns: Json }
      public_sitemap_data: { Args: Record<PropertyKey, never>; Returns: Json }
      public_specialist_profile: { Args: { p_id: string }; Returns: Json }
      push_forget_device: { Args: { p_token: string }; Returns: undefined }
      push_forget_token: { Args: { p_token: string }; Returns: undefined }
      push_register_device: {
        Args: { p_app_version?: string; p_platform: string; p_token: string }
        Returns: undefined
      }
      push_tokens_housekeeping: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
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
      rec_discovery_profile: {
        Args: { p_day_end?: string; p_day_start?: string }
        Returns: Json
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
      rec_get_config: { Args: Record<PropertyKey, never>; Returns: Json }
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
      rec_my_preferences: { Args: Record<PropertyKey, never>; Returns: Json }
      rec_my_profile: { Args: Record<PropertyKey, never>; Returns: Json }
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
      rec_people_proof: {
        Args: {
          p_candidate: string
          p_city: number
          p_dest: string
          p_following: string[]
          p_mutual_count: number
          p_origin: string
          p_reason: string
          p_shared_groups: number
          p_viewer: string
        }
        Returns: Json
      }
      rec_prune_retention: { Args: { p_limit?: number }; Returns: number }
      rec_purge_orphans: { Args: { p_limit?: number }; Returns: Json }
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
      rec_similar_to_seed: {
        Args: { p_limit?: number; p_seed: string }
        Returns: Json
      }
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
      refund_ai_usage_signed: {
        Args: {
          p_issued_at_ms: number
          p_reason: string
          p_signature: string
          p_usage_event_id: string
        }
        Returns: Json
      }
      register_comment_blog_mentions: {
        Args: {
          p_article_ids: string[]
          p_comment_id: string
          p_journey?: boolean
        }
        Returns: Json
      }
      register_comment_mentions: {
        Args: {
          p_comment_id: string
          p_journey?: boolean
          p_link_path?: string
          p_mentioned_ids: string[]
        }
        Returns: Json
      }
      register_for_event: {
        Args: { p_contribution?: number; p_event_id: string }
        Returns: Json
      }
      register_message_blog_mentions: {
        Args: { p_article_ids: string[]; p_message_id: string }
        Returns: Json
      }
      register_message_mentions: {
        Args: {
          p_link_path?: string
          p_mentioned_ids: string[]
          p_message_id: string
        }
        Returns: Json
      }
      relocation_case_invitations: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      relocation_case_respond: {
        Args: { p_accept: boolean; p_case_id: string }
        Returns: Json
      }
      relocation_dashboard_v1: {
        Args: Record<PropertyKey, never>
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
      render_notification_email_core: {
        Args: { p_kind: string; p_lang: string; p_params: Json }
        Returns: {
          body: string
          cta_text: string
          subject: string
        }[]
      }
      render_notification_email_sw: {
        Args: { p_kind: string; p_params: Json }
        Returns: {
          body: string
          cta_text: string
          subject: string
        }[]
      }
      render_payment_receipt_email: {
        Args: { p_lang: string; p_params: Json }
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
      request_client_meta: { Args: Record<PropertyKey, never>; Returns: Json }
      request_mfa_reset: { Args: Record<PropertyKey, never>; Returns: Json }
      require_live_session: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      require_second_factor: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      review_delete: { Args: { p_business_id: string }; Returns: Json }
      review_json: { Args: { p_review_id: string }; Returns: Json }
      review_submit: {
        Args: { p_business_id: string; p_comment: string; p_rating: number }
        Returns: Json
      }
      save_market_item: {
        Args: { p_cart_name: string; p_item_id: string }
        Returns: Json
      }
      save_post_slides: {
        Args: { p_post_id: string; p_slides: Json }
        Returns: number
      }
      search_business_category_terms: {
        Args: { p_categories: string[] }
        Returns: string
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
      search_excluded_user_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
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
      search_reindex_profiles_batch: {
        Args: { p_after_id?: string; p_batch_size?: number }
        Returns: Json
      }
      search_suggest_v1: {
        Args: { p_limit?: number; p_prefix: string; p_types?: string[] }
        Returns: Json
      }
      seed_load_ramp_users_batch: {
        Args: { p_end: number; p_start: number }
        Returns: {
          inserted_identities: number
          inserted_users: number
        }[]
      }
      seed_viral_mass_actions: {
        Args: {
          p_follower_count: number
          p_influencer_count: number
          p_posts_per_influencer: number
          p_stamp_count: number
        }
        Returns: Json
      }
      service_booking_admin_approve: {
        Args: { p_note?: string; p_request_id: string }
        Returns: Json
      }
      service_booking_admin_mark_refund95: {
        Args: { p_booking_id: string; p_processed?: boolean }
        Returns: Json
      }
      service_booking_admin_refuse: {
        Args: { p_reason: string; p_request_id: string }
        Returns: Json
      }
      service_is_listed: {
        Args: { p_archived_at: string; p_paused: boolean; p_status: string }
        Returns: boolean
      }
      service_list_mine: { Args: Record<PropertyKey, never>; Returns: Json }
      service_public_json: {
        Args: {
          p_reason: string
          p_service: Omit<
            Database["public"]["Tables"]["services"]["Row"],
            Database["public"]["Tables"]["services"]["ComputedFields"]
          >
          p_video_open: boolean
        }
        Returns: Json
      }
      service_remove: { Args: { p_service_id: string }; Returns: Json }
      service_save: {
        Args: { p_payload: Json; p_service_id?: string }
        Returns: Json
      }
      session_bootstrap: { Args: Record<PropertyKey, never>; Returns: Json }
      session_first_factor_is_credential: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      session_has_second_factor: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      session_in_good_standing: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      session_next_session: { Args: Record<PropertyKey, never>; Returns: Json }
      session_pulse: { Args: Record<PropertyKey, never>; Returns: Json }
      set_group_notifications: {
        Args: { p_group_id: string; p_on: boolean }
        Returns: boolean
      }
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
      shorts_admin_overview: { Args: Record<PropertyKey, never>; Returns: Json }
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
          ranking: NonNullable<Json>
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
      shorts_attach_media_signed: {
        Args: {
          p_issued_at_ms: number
          p_master_manifest_path: string
          p_poster_path: string
          p_processed_size_bytes: number
          p_short_id: string
          p_signature: string
          p_thumbnail_path: string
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
      shorts_can_moderate: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      shorts_check_rate_limit: {
        Args: { p_bucket: string; p_max: number; p_window_seconds: number }
        Returns: boolean
      }
      shorts_check_rate_limit_at: {
        Args: {
          p_at: string
          p_bucket: string
          p_max: number
          p_window_seconds: number
        }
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
      shorts_complete_upload_signed: {
        Args: {
          p_issued_at_ms: number
          p_media: string
          p_signature: string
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
      shorts_engagement_apply: {
        Args: {
          p_events: Json
          p_record_raw_events: boolean
          p_short: Omit<
            Database["public"]["Tables"]["shorts"]["Row"],
            Database["public"]["Tables"]["shorts"]["ComputedFields"]
          >
          p_surface: string
          p_uid: string
        }
        Returns: Json
      }
      shorts_fold_counter_deltas: { Args: { p_limit?: number }; Returns: Json }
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
      shorts_get_config: { Args: Record<PropertyKey, never>; Returns: Json }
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
      shorts_ingest_engagement_batch: {
        Args: { p_batch: Json; p_budget_ms?: number }
        Returns: Json
      }
      shorts_is_visible: {
        Args: {
          p_short: Omit<
            Database["public"]["Tables"]["shorts"]["Row"],
            Database["public"]["Tables"]["shorts"]["ComputedFields"]
          >
        }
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
      shorts_playback_facts: {
        Args: { p_ids: string[] }
        Returns: {
          author_user_id: string
          id: string
        }[]
      }
      shorts_public_card_json: {
        Args: {
          p_page: Omit<
            Database["public"]["Tables"]["business_profiles"]["Row"],
            Database["public"]["Tables"]["business_profiles"]["ComputedFields"]
          >
          p_short: Omit<
            Database["public"]["Tables"]["shorts"]["Row"],
            Database["public"]["Tables"]["shorts"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      shorts_public_cards: { Args: { p_ids: string[] }; Returns: Json }
      shorts_public_recent: {
        Args: { p_before: string; p_limit: number }
        Returns: Json
      }
      shorts_publish: {
        Args: {
          p_caption: string
          p_category: string
          p_country_id: string
          p_hashtags?: string[]
          p_language: string
          p_route_phrase?: string
          p_short_id: string
          p_visibility: string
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
      shorts_rescore_pending_apply: {
        Args: { p_limit?: number }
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
      shorts_viewer_overlay: {
        Args: {
          p_author_ids: string[]
          p_page_ids: string[]
          p_short_ids: string[]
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
      show_limit: { Args: Record<PropertyKey, never>; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      social_apply_desired_state: {
        Args: {
          p_desired: boolean
          p_entity_id: string
          p_kind: string
          p_message_id?: string
          p_user_id: string
        }
        Returns: Json
      }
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
      specialist_admin_verification_queue: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      specialist_identity_from_profile: {
        Args: { p_owner: string }
        Returns: undefined
      }
      specialist_identity_of: {
        Args: { p_owner: string }
        Returns: {
          bio: string
          cover_background_id: string
          cover_url: string
          display_name: string
          logo_url: string
        }[]
      }
      specialist_refuse: {
        Args: { p_hint: string; p_message: string; p_status: number }
        Returns: undefined
      }
      specialist_register: {
        Args: {
          p_address: string
          p_categories: string[]
          p_continent_id: string
          p_country_id: string
          p_email: string
          p_phone: string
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
      specialist_require_verification_staff: {
        Args: Record<PropertyKey, never>
        Returns: undefined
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
      specialist_validate_patch: { Args: { p_patch: Json }; Returns: Json }
      specialist_verification_is_staff: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      specialist_verification_log: {
        Args: {
          p_action: string
          p_actor_kind: string
          p_business_id: string
          p_metadata?: Json
          p_verification_id: string
        }
        Returns: undefined
      }
      specialist_verification_notify: {
        Args: { p_business_id: string; p_kind: string; p_note: string }
        Returns: undefined
      }
      specialist_verification_page_state: {
        Args: { p_business_id: string }
        Returns: string
      }
      specialist_verification_policies: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      specialist_verification_policy: {
        Args: { p_key: string }
        Returns: boolean
      }
      specialist_verification_state: {
        Args: { p_business_id: string }
        Returns: Json
      }
      staff_account: { Args: { p_user: string }; Returns: boolean }
      staff_assert_second_factor: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      staff_handoff_assurance: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      staff_resolve_report: {
        Args: { p_action: string; p_report_id: string }
        Returns: Json
      }
      staff_review_activation: {
        Args: { p_action: string; p_request_id: string }
        Returns: Json
      }
      staff_second_factor_deadline: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      staff_second_factor_ok: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      staff_second_factor_status: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      staff_set_business_status: {
        Args: {
          p_action: string
          p_business_id: string
          p_months?: number
          p_reason?: string
        }
        Returns: Json
      }
      staff_token_session: { Args: Record<PropertyKey, never>; Returns: string }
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
      support_contact_id: { Args: Record<PropertyKey, never>; Returns: string }
      takes_bookings: {
        Args: {
          p_service: Omit<
            Database["public"]["Tables"]["services"]["Row"],
            Database["public"]["Tables"]["services"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      talent_apply: {
        Args: { p_cover_letter?: string; p_cv_key?: string; p_job_id: string }
        Returns: Json
      }
      talent_discoverable: {
        Args: {
          p: Omit<
            Database["public"]["Tables"]["talent_profiles"]["Row"],
            Database["public"]["Tables"]["talent_profiles"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      talent_event: {
        Args: {
          p_actor_kind?: string
          p_application_id: string
          p_from?: string
          p_kind: string
          p_org_id: string
          p_to?: string
        }
        Returns: undefined
      }
      talent_get_public_job: { Args: { p_job_id: string }; Returns: Json }
      talent_job_details: { Args: { p_details: Json }; Returns: Json }
      talent_job_is_public: {
        Args: {
          j: Omit<
            Database["public"]["Tables"]["talent_jobs"]["Row"],
            Database["public"]["Tables"]["talent_jobs"]["ComputedFields"]
          >
          o: Omit<
            Database["public"]["Tables"]["organizations"]["Row"],
            Database["public"]["Tables"]["organizations"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      talent_job_publicly_open: {
        Args: { p_closes_at: string; p_org_id: string; p_status: string }
        Returns: boolean
      }
      talent_list_open_jobs: {
        Args: {
          p_before?: string
          p_country?: string
          p_limit?: number
          p_query?: string
          p_workplace?: string
        }
        Returns: Json
      }
      talent_my_applications: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      talent_notify: {
        Args: {
          p_body: string
          p_dedupe: string
          p_title: string
          p_user_id: string
        }
        Returns: undefined
      }
      talent_profile_codes: { Args: { p_value: Json }; Returns: string[] }
      talent_profile_delete: { Args: Record<PropertyKey, never>; Returns: Json }
      talent_profile_entries: {
        Args: { p_key: string; p_max: number; p_sections: Json }
        Returns: Json[]
      }
      talent_profile_get_mine: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      talent_profile_get_public: {
        Args: { p_profile_id: string }
        Returns: Json
      }
      talent_profile_int: { Args: { p_value: Json }; Returns: number }
      talent_profile_json: {
        Args: { p_audience: string; p_profile_id: string }
        Returns: Json
      }
      talent_profile_owned: { Args: { p_profile_id: string }; Returns: boolean }
      talent_profile_public_cv: { Args: { p_user_id: string }; Returns: string }
      talent_profile_save: {
        Args: { p_expected_version: number; p_profile: Json; p_sections?: Json }
        Returns: Json
      }
      talent_profile_text: {
        Args: { p_max: number; p_value: Json }
        Returns: string
      }
      talent_public_job_json: {
        Args: {
          j: Omit<
            Database["public"]["Tables"]["talent_jobs"]["Row"],
            Database["public"]["Tables"]["talent_jobs"]["ComputedFields"]
          >
          o: Omit<
            Database["public"]["Tables"]["organizations"]["Row"],
            Database["public"]["Tables"]["organizations"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      talent_text_has_external_contact: {
        Args: { p_text: string }
        Returns: boolean
      }
      talent_validate_job: {
        Args: {
          p_city: string
          p_closes_at: string
          p_country_code: string
          p_description: string
          p_employment_type: string
          p_salary_currency: string
          p_salary_max: number
          p_salary_min: number
          p_salary_period: string
          p_title: string
          p_workplace: string
        }
        Returns: undefined
      }
      talent_withdraw_application: {
        Args: { p_application_id: string }
        Returns: Json
      }
      text_is_clean: { Args: { p: string }; Returns: boolean }
      transfer_evidence_audit: {
        Args: { p_action: string; p_evidence_id: string; p_metadata: Json }
        Returns: undefined
      }
      transfer_evidence_delete_photo: {
        Args: { p_evidence_id: string }
        Returns: string
      }
      transfer_evidence_for_member: {
        Args: { p_user_id: string }
        Returns: Json
      }
      transfer_evidence_forget_keys: {
        Args: { p_ids: string[] }
        Returns: number
      }
      transfer_evidence_list: {
        Args: { p_references: string[]; p_sources: string[] }
        Returns: Json
      }
      transfer_evidence_photo_key: {
        Args: { p_evidence_id: string }
        Returns: string
      }
      transfer_evidence_purge_due: { Args: { p_limit?: number }; Returns: Json }
      transfer_evidence_record: {
        Args: {
          p_accuracy_m: number
          p_latitude: number
          p_located_at: string
          p_longitude: number
          p_network_country: string
          p_photo_key: string
          p_photo_taken_at: string
          p_purpose: string
          p_user_agent: string
          p_user_id: string
        }
        Returns: Json
      }
      transfer_evidence_staff_list: {
        Args: { p_references: string[] }
        Returns: Json
      }
      transfer_evidence_staff_may: {
        Args: { p_source: string }
        Returns: boolean
      }
      transfer_evidence_staff_may_manage: {
        Args: { p_source: string }
        Returns: boolean
      }
      transfer_open_payment_references: {
        Args: { p_claim_payment?: boolean }
        Returns: Json
      }
      transfer_reference_name: {
        Args: { p_full_name: string }
        Returns: string
      }
      transfer_reference_new: {
        Args: { p_prefix: string; p_source: string; p_user_id: string }
        Returns: string
      }
      unblock_user: { Args: { p_user_id: string }; Returns: Json }
      unfollow_organization: { Args: { p_org_id: string }; Returns: Json }
      unfollow_user: { Args: { p_user_id: string }; Returns: Json }
      update_coordinator_city: {
        Args: { p_new_city: string; p_user_id: string }
        Returns: Json
      }
      users_are_blocked: {
        Args: { p_a: string; p_b: string }
        Returns: boolean
      }
      video_bookings_open: { Args: { p_business_id: string }; Returns: boolean }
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
      worker_is_active: { Args: Record<PropertyKey, never>; Returns: boolean }
      worker_log_action: {
        Args: {
          p_action: string
          p_entity_id?: string
          p_entity_type?: string
          p_permission: string
        }
        Returns: undefined
      }
      worker_log_session: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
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
        Args: Record<PropertyKey, never>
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
