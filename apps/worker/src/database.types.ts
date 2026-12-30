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
    PostgrestVersion: "14.18"
  }
  api: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      art_piece_library: {
        Row: {
          art_type: string | null
          artist_id: string | null
          artist_name: string | null
          created_at: string | null
          id: string | null
          legacy_artist_text: string | null
          linked_items: Json | null
          name: string | null
          raw: Json | null
          source_id: string | null
          source_system: string | null
          status: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      coke_capture_inventory: {
        Row: {
          approval_index_complete: boolean | null
          asset_details_complete: boolean | null
          asset_index_complete: boolean | null
          capture_key: string | null
          errors: Json | null
          expected_counts: Json | null
          id: string | null
          load_completed_at: string | null
          load_started_at: string | null
          media_downloaded: number | null
          observed_counts: Json | null
          source_captured_at: string | null
          source_commit_sha: string | null
          source_manifest_sha256: string | null
          status: string | null
        }
        ComputedFields: never
        Insert: {
          approval_index_complete?: boolean | null
          asset_details_complete?: boolean | null
          asset_index_complete?: boolean | null
          capture_key?: string | null
          errors?: Json | null
          expected_counts?: Json | null
          id?: string | null
          load_completed_at?: string | null
          load_started_at?: string | null
          media_downloaded?: number | null
          observed_counts?: Json | null
          source_captured_at?: string | null
          source_commit_sha?: string | null
          source_manifest_sha256?: string | null
          status?: string | null
        }
        Update: {
          approval_index_complete?: boolean | null
          asset_details_complete?: boolean | null
          asset_index_complete?: boolean | null
          capture_key?: string | null
          errors?: Json | null
          expected_counts?: Json | null
          id?: string | null
          load_completed_at?: string | null
          load_started_at?: string | null
          media_downloaded?: number | null
          observed_counts?: Json | null
          source_captured_at?: string | null
          source_commit_sha?: string | null
          source_manifest_sha256?: string | null
          status?: string | null
        }
        Relationships: []
      }
      coke_current_approval_item: {
        Row: {
          approval_route_id: string | null
          capture_id: string | null
          company_label: string | null
          current_stage: string | null
          item_id: string | null
          item_type: string | null
          last_action_text: string | null
          preview_path: string | null
          source_url: string | null
          status: string | null
          submitted_text: string | null
          title: string | null
          version_count: number | null
          view_count: number | null
        }
        ComputedFields: never
        Insert: {
          approval_route_id?: string | null
          capture_id?: string | null
          company_label?: string | null
          current_stage?: string | null
          item_id?: string | null
          item_type?: string | null
          last_action_text?: string | null
          preview_path?: string | null
          source_url?: string | null
          status?: string | null
          submitted_text?: string | null
          title?: string | null
          version_count?: number | null
          view_count?: number | null
        }
        Update: {
          approval_route_id?: string | null
          capture_id?: string | null
          company_label?: string | null
          current_stage?: string | null
          item_id?: string | null
          item_type?: string | null
          last_action_text?: string | null
          preview_path?: string | null
          source_url?: string | null
          status?: string | null
          submitted_text?: string | null
          title?: string | null
          version_count?: number | null
          view_count?: number | null
        }
        Relationships: []
      }
      coke_current_asset: {
        Row: {
          asset_id: string | null
          asset_name: string | null
          capture_id: string | null
          description: string | null
          details_path: string | null
          download_path: string | null
          file_size_bytes: number | null
          file_size_display: string | null
          file_type: string | null
          page_number: number | null
          preview_path: string | null
          raw_tag_string: string | null
          thumbnail_path: string | null
          uploaded_at_text: string | null
          uploaded_by_label: string | null
        }
        ComputedFields: never
        Insert: {
          asset_id?: string | null
          asset_name?: string | null
          capture_id?: string | null
          description?: string | null
          details_path?: string | null
          download_path?: string | null
          file_size_bytes?: number | null
          file_size_display?: string | null
          file_type?: string | null
          page_number?: number | null
          preview_path?: string | null
          raw_tag_string?: string | null
          thumbnail_path?: string | null
          uploaded_at_text?: string | null
          uploaded_by_label?: string | null
        }
        Update: {
          asset_id?: string | null
          asset_name?: string | null
          capture_id?: string | null
          description?: string | null
          details_path?: string | null
          download_path?: string | null
          file_size_bytes?: number | null
          file_size_display?: string | null
          file_type?: string | null
          page_number?: number | null
          preview_path?: string | null
          raw_tag_string?: string | null
          thumbnail_path?: string | null
          uploaded_at_text?: string | null
          uploaded_by_label?: string | null
        }
        Relationships: []
      }
      coke_current_contract_manufacturer: {
        Row: {
          capture_id: string | null
          contract_id: string | null
          exact_name: string | null
          expiration_display: string | null
          manufacturer_id: string | null
          source_path: string | null
          status: string | null
        }
        ComputedFields: never
        Insert: {
          capture_id?: string | null
          contract_id?: string | null
          exact_name?: string | null
          expiration_display?: string | null
          manufacturer_id?: string | null
          source_path?: string | null
          status?: string | null
        }
        Update: {
          capture_id?: string | null
          contract_id?: string | null
          exact_name?: string | null
          expiration_display?: string | null
          manufacturer_id?: string | null
          source_path?: string | null
          status?: string | null
        }
        Relationships: []
      }
      coke_current_manufacturer_submission: {
        Row: {
          address_line_1: string | null
          address_line_2: string | null
          annual_cost_response: string | null
          approval_route_id: string | null
          capture_id: string | null
          city: string | null
          commencement_text: string | null
          comments: string | null
          company_label: string | null
          contact_email: string | null
          contact_name: string | null
          contact_phone: string | null
          country: string | null
          current_stage: string | null
          expiration_text: string | null
          item_id: string | null
          item_type: string | null
          last_action_text: string | null
          legal_name: string | null
          licensed_products_text: string | null
          postal_code: string | null
          preview_path: string | null
          region: string | null
          source_url: string | null
          status: string | null
          subcontractor_response: string | null
          submitted_text: string | null
          title: string | null
          version_count: number | null
          view_count: number | null
          website: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      coke_current_packaging_submission: {
        Row: {
          approval_route_id: string | null
          capture_id: string | null
          company_label: string | null
          current_stage: string | null
          item_id: string | null
          item_type: string | null
          last_action_text: string | null
          metadata: Json | null
          preview_path: string | null
          source_url: string | null
          status: string | null
          submitted_text: string | null
          title: string | null
          version_count: number | null
          view_count: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      coke_current_product_submission: {
        Row: {
          approval_route_id: string | null
          capture_id: string | null
          company_label: string | null
          current_stage: string | null
          item_id: string | null
          item_type: string | null
          last_action_text: string | null
          metadata: Json | null
          preview_path: string | null
          source_url: string | null
          status: string | null
          submitted_text: string | null
          title: string | null
          version_count: number | null
          view_count: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      coke_current_royalty_report: {
        Row: {
          capture_id: string | null
          contract_id: string | null
          currency_code: string | null
          period_label: string | null
          report_source_key: string | null
          royalty_amount: number | null
          royalty_amount_display: string | null
          source_path: string | null
          status: string | null
        }
        ComputedFields: never
        Insert: {
          capture_id?: string | null
          contract_id?: string | null
          currency_code?: string | null
          period_label?: string | null
          report_source_key?: string | null
          royalty_amount?: number | null
          royalty_amount_display?: string | null
          source_path?: string | null
          status?: string | null
        }
        Update: {
          capture_id?: string | null
          contract_id?: string | null
          currency_code?: string | null
          period_label?: string | null
          report_source_key?: string | null
          royalty_amount?: number | null
          royalty_amount_display?: string | null
          source_path?: string | null
          status?: string | null
        }
        Relationships: []
      }
      coke_current_sku: {
        Row: {
          approval_item_id: string | null
          approval_item_resolution_status: string | null
          capture_id: string | null
          deactivation_date: string | null
          deactivation_reason: string | null
          primary_property_label: string | null
          product_label: string | null
          property_list_raw: string | null
          sku: string | null
          sku_source_id: string | null
          sku_title: string | null
          source_label: string | null
        }
        ComputedFields: never
        Insert: {
          approval_item_id?: string | null
          approval_item_resolution_status?: never
          capture_id?: string | null
          deactivation_date?: string | null
          deactivation_reason?: string | null
          primary_property_label?: string | null
          product_label?: string | null
          property_list_raw?: string | null
          sku?: string | null
          sku_source_id?: string | null
          sku_title?: string | null
          source_label?: string | null
        }
        Update: {
          approval_item_id?: string | null
          approval_item_resolution_status?: never
          capture_id?: string | null
          deactivation_date?: string | null
          deactivation_reason?: string | null
          primary_property_label?: string | null
          product_label?: string | null
          property_list_raw?: string | null
          sku?: string | null
          sku_source_id?: string | null
          sku_title?: string | null
          source_label?: string | null
        }
        Relationships: []
      }
      coldlion_licensor_reconciliation: {
        Row: {
          canonical_not_active: boolean | null
          coldlion_source_ref_count: number | null
          company_code: string | null
          designflow_source_ref_count: number | null
          division_code: string | null
          first_seen_at: string | null
          item_cooccurrence_count: number | null
          last_seen_at: string | null
          last_sync_run_id: string | null
          matched_code: string | null
          matched_licensor_id: string | null
          matched_name: string | null
          matched_status:
            | "active"
            | "inactive"
            | "archived"
            | "deleted"
            | "potential"
            | null
          mg_code: string | null
          mg_type_code: string | null
          mg_type_desc: string | null
          name_differs_from_canonical: boolean | null
          open_review_confidence: string | null
          open_review_id: string | null
          open_review_proposed_licensor_id: string | null
          open_review_reason: string | null
          open_review_resolved_licensor_id: string | null
          open_review_status: string | null
          resolution_reason: string | null
          resolution_status: string | null
          source_name: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      coldlion_property_reconciliation: {
        Row: {
          canonical_not_active: boolean | null
          canonical_parent_code: string | null
          canonical_parent_licensor_id: string | null
          canonical_parent_name: string | null
          canonical_parent_status:
            | "active"
            | "inactive"
            | "archived"
            | "deleted"
            | "potential"
            | null
          coldlion_lacks_parent_edge: boolean | null
          coldlion_source_ref_count: number | null
          company_code: string | null
          designflow_source_ref_count: number | null
          division_code: string | null
          first_seen_at: string | null
          item_cooccurrence_count: number | null
          last_seen_at: string | null
          last_sync_run_id: string | null
          matched_code: string | null
          matched_name: string | null
          matched_property_id: string | null
          matched_status:
            | "active"
            | "inactive"
            | "archived"
            | "deleted"
            | "potential"
            | null
          mg_code: string | null
          mg_type_code: string | null
          mg_type_desc: string | null
          name_differs_from_canonical: boolean | null
          open_review_confidence: string | null
          open_review_id: string | null
          open_review_proposed_property_id: string | null
          open_review_reason: string | null
          open_review_resolved_property_id: string | null
          open_review_status: string | null
          resolution_reason: string | null
          resolution_status: string | null
          source_name: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      coldlion_taxonomy_cutover_summary: {
        Row: {
          division_count: number | null
          earliest_first_seen_at: string | null
          entity_type: string | null
          latest_last_seen_at: string | null
          linked_rows: number | null
          mirror_rows: number | null
          resolution_status: string | null
          unlinked_rows: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      crm_account_list: {
        Row: {
          account_owner_profile_id: string | null
          chain_type: string | null
          company_type: string | null
          customer_status: string | null
          display_name: string | null
          domain: string | null
          id: string | null
          is_potential: boolean | null
          name: string | null
          primary_salesperson_profile_id: string | null
          routing_aliases: string | null
          so_patterns: string | null
          status:
            | "active"
            | "inactive"
            | "archived"
            | "deleted"
            | "potential"
            | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          account_owner_profile_id?: string | null
          chain_type?: string | null
          company_type?: string | null
          customer_status?: string | null
          display_name?: string | null
          domain?: string | null
          id?: string | null
          is_potential?: boolean | null
          name?: string | null
          primary_salesperson_profile_id?: string | null
          routing_aliases?: string | null
          so_patterns?: string | null
          status?:
            | "active"
            | "inactive"
            | "archived"
            | "deleted"
            | "potential"
            | null
          updated_at?: string | null
        }
        Update: {
          account_owner_profile_id?: string | null
          chain_type?: string | null
          company_type?: string | null
          customer_status?: string | null
          display_name?: string | null
          domain?: string | null
          id?: string | null
          is_potential?: boolean | null
          name?: string | null
          primary_salesperson_profile_id?: string | null
          routing_aliases?: string | null
          so_patterns?: string | null
          status?:
            | "active"
            | "inactive"
            | "archived"
            | "deleted"
            | "potential"
            | null
          updated_at?: string | null
        }
        Relationships: []
      }
      crm_account_overview: {
        Row: {
          company_id: string | null
          company_name: string | null
          company_status:
            | "active"
            | "inactive"
            | "archived"
            | "deleted"
            | "potential"
            | null
          contact_count: number | null
          department_count: number | null
          latest_opportunity_at: string | null
          opportunity_count: number | null
          production_order_count: number | null
          project_count: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      crm_ai_model_config_list: {
        Row: {
          email_routing_model: string | null
          fireflies_routing_model: string | null
          id: string | null
          name: string | null
          opportunity_summary_model: string | null
          transcript_split_model: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          email_routing_model?: string | null
          fireflies_routing_model?: string | null
          id?: string | null
          name?: string | null
          opportunity_summary_model?: string | null
          transcript_split_model?: string | null
          updated_at?: string | null
        }
        Update: {
          email_routing_model?: string | null
          fireflies_routing_model?: string | null
          id?: string | null
          name?: string | null
          opportunity_summary_model?: string | null
          transcript_split_model?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      crm_approval_queue: {
        Row: {
          due_date: string | null
          id: string | null
          licensor_comments: string | null
          name: string | null
          opportunity_id: string | null
          opportunity_name: string | null
          opportunity_stage: string | null
          property_name: string | null
          response_date: string | null
          stage: string | null
          submitted_date: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      crm_contact_list: {
        Row: {
          company_customer_status: string | null
          company_id: string | null
          company_name: string | null
          contact_type: string | null
          department_id: string | null
          department_name: string | null
          email: string | null
          first_name: string | null
          id: string | null
          job_title: string | null
          last_name: string | null
          name: string | null
          phone: string | null
          scope: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "contact_company_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "crm_account_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_company_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "crm_account_overview"
            referencedColumns: ["company_id"]
          },
          {
            foreignKeyName: "contact_company_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "crm_customer_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_company_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "crm_customer_overview"
            referencedColumns: ["company_id"]
          },
          {
            foreignKeyName: "contact_company_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "crm_customer_picker_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_company_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "dam_customer_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_company_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "pm_customer_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_company_crm_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "crm_department_list"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_contact_segment_counts: {
        Row: {
          contact_count: number | null
          crm_segment: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      crm_contact_segment_list: {
        Row: {
          company_customer_status: string | null
          company_id: string | null
          company_name: string | null
          contact_type: string | null
          crm_segment: string | null
          department_id: string | null
          department_name: string | null
          email: string | null
          first_name: string | null
          id: string | null
          job_title: string | null
          last_name: string | null
          name: string | null
          phone: string | null
          scope: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "contact_company_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "crm_account_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_company_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "crm_account_overview"
            referencedColumns: ["company_id"]
          },
          {
            foreignKeyName: "contact_company_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "crm_customer_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_company_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "crm_customer_overview"
            referencedColumns: ["company_id"]
          },
          {
            foreignKeyName: "contact_company_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "crm_customer_picker_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_company_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "dam_customer_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_company_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "pm_customer_list"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_company_crm_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "crm_department_list"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_customer_list: {
        Row: {
          account_owner_profile_id: string | null
          chain_type: string | null
          company_type: string | null
          customer_status: string | null
          display_name: string | null
          domain: string | null
          id: string | null
          is_potential: boolean | null
          logo_url: string | null
          name: string | null
          primary_salesperson_profile_id: string | null
          routing_aliases: string | null
          so_patterns: string | null
          status:
            | "active"
            | "inactive"
            | "archived"
            | "deleted"
            | "potential"
            | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          account_owner_profile_id?: string | null
          chain_type?: string | null
          company_type?: string | null
          customer_status?: string | null
          display_name?: string | null
          domain?: string | null
          id?: string | null
          is_potential?: boolean | null
          logo_url?: never
          name?: string | null
          primary_salesperson_profile_id?: string | null
          routing_aliases?: string | null
          so_patterns?: string | null
          status?:
            | "active"
            | "inactive"
            | "archived"
            | "deleted"
            | "potential"
            | null
          updated_at?: string | null
        }
        Update: {
          account_owner_profile_id?: string | null
          chain_type?: string | null
          company_type?: string | null
          customer_status?: string | null
          display_name?: string | null
          domain?: string | null
          id?: string | null
          is_potential?: boolean | null
          logo_url?: never
          name?: string | null
          primary_salesperson_profile_id?: string | null
          routing_aliases?: string | null
          so_patterns?: string | null
          status?:
            | "active"
            | "inactive"
            | "archived"
            | "deleted"
            | "potential"
            | null
          updated_at?: string | null
        }
        Relationships: []
      }
      crm_customer_overview: {
        Row: {
          company_id: string | null
          company_name: string | null
          company_status:
            | "active"
            | "inactive"
            | "archived"
            | "deleted"
            | "potential"
            | null
          contact_count: number | null
          department_count: number | null
          latest_opportunity_at: string | null
          opportunity_count: number | null
          production_order_count: number | null
          project_count: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      crm_customer_picker_list: {
        Row: {
          core_status:
            | "active"
            | "inactive"
            | "archived"
            | "deleted"
            | "potential"
            | null
          crm_status:
            | "active"
            | "inactive"
            | "archived"
            | "deleted"
            | "potential"
            | null
          crm_status_changed_at: string | null
          crm_status_reason: string | null
          display_name: string | null
          id: string | null
          name: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      crm_department_list: {
        Row: {
          active: boolean | null
          category: string | null
          company_id: string | null
          company_name: string | null
          division: string | null
          id: string | null
          name: string | null
          primary_contact_email: string | null
          primary_contact_id: string | null
          primary_contact_name: string | null
          sort_order: number | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      crm_email_routing_queue: {
        Row: {
          body_preview: string | null
          company_id: string | null
          company_name: string | null
          department_id: string | null
          department_name: string | null
          detected_po_numbers: string | null
          detected_so_numbers: string | null
          id: string | null
          opportunity_id: string | null
          opportunity_name: string | null
          opportunity_stage: string | null
          received_at: string | null
          recipients: string | null
          routing_method: string | null
          routing_status: string | null
          sender: string | null
          subject: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      crm_factory_picker_list: {
        Row: {
          code: string | null
          core_status:
            | "active"
            | "inactive"
            | "archived"
            | "deleted"
            | "potential"
            | null
          crm_status:
            | "active"
            | "inactive"
            | "archived"
            | "deleted"
            | "potential"
            | null
          crm_status_changed_at: string | null
          crm_status_reason: string | null
          display_name: string | null
          id: string | null
          name: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      crm_ignore_rule_list: {
        Row: {
          created_at: string | null
          emails_skipped: number | null
          id: string | null
          match_type: string | null
          name: string | null
          pattern: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          emails_skipped?: number | null
          id?: string | null
          match_type?: string | null
          name?: string | null
          pattern?: string | null
        }
        Update: {
          created_at?: string | null
          emails_skipped?: number | null
          id?: string | null
          match_type?: string | null
          name?: string | null
          pattern?: string | null
        }
        Relationships: []
      }
      crm_ingested_domain_list: {
        Row: {
          customer_id: string | null
          customer_name: string | null
          customer_status: string | null
          display_name: string | null
          domain: string | null
          email_count: number | null
          first_seen_at: string | null
          id: string | null
          last_seen_at: string | null
          last_sender: string | null
          sample_subject: string | null
          status: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      crm_meeting_list: {
        Row: {
          action_items: string | null
          company_customer_status: string | null
          company_id: string | null
          company_name: string | null
          contact_email: string | null
          contact_id: string | null
          contact_name: string | null
          date: string | null
          department_id: string | null
          department_name: string | null
          fireflies_transcript_id: string | null
          id: string | null
          name: string | null
          participants: string | null
          source: string | null
          summary: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      crm_note_list: {
        Row: {
          action_items: string | null
          body: string | null
          company_id: string | null
          company_name: string | null
          contact_email: string | null
          contact_id: string | null
          contact_name: string | null
          created_at: string | null
          department_id: string | null
          department_name: string | null
          fireflies_transcript_id: string | null
          id: string | null
          opportunity_id: string | null
          opportunity_name: string | null
          opportunity_stage: string | null
          source: string | null
          title: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      crm_opportunity_list: {
        Row: {
          ai_state: string | null
          ai_summary: string | null
          amount: number | null
          close_date: string | null
          company_customer_status: string | null
          company_id: string | null
          company_name: string | null
          contact_email: string | null
          contact_id: string | null
          contact_name: string | null
          department_id: string | null
          department_name: string | null
          division: string | null
          factory_id: string | null
          factory_name: string | null
          hard_delivery_date: string | null
          id: string | null
          name: string | null
          owner_profile_id: string | null
          production_po_number: string | null
          program_type: string | null
          project_id: string | null
          project_title: string | null
          sales_order_number: string | null
          season_year: string | null
          stage: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      crm_task_list: {
        Row: {
          assignee_email: string | null
          assignee_name: string | null
          assignee_profile_id: string | null
          body: string | null
          company_id: string | null
          company_name: string | null
          contact_email: string | null
          contact_id: string | null
          contact_name: string | null
          created_at: string | null
          department_id: string | null
          department_name: string | null
          due_at: string | null
          id: string | null
          opportunity_id: string | null
          opportunity_name: string | null
          opportunity_stage: string | null
          status: string | null
          title: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      dam_asset_library: {
        Row: {
          asset_type: string | null
          company_name: string | null
          file_type: string | null
          filename: string | null
          id: string | null
          licensor_name: string | null
          product_subtype_name: string | null
          property_name: string | null
          relative_path: string | null
          sku: string | null
          style_group_id: string | null
          style_group_sku: string | null
          style_group_title: string | null
          thumbnail_url: string | null
          title: string | null
          updated_at: string | null
          workflow_status: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      dam_character_usage: {
        Row: {
          core_character_id: string | null
          is_priority: boolean | null
          updated_at: string | null
          usage_count: number | null
        }
        ComputedFields: never
        Insert: {
          core_character_id?: string | null
          is_priority?: boolean | null
          updated_at?: string | null
          usage_count?: number | null
        }
        Update: {
          core_character_id?: string | null
          is_priority?: boolean | null
          updated_at?: string | null
          usage_count?: number | null
        }
        Relationships: []
      }
      dam_customer_list: {
        Row: {
          core_status:
            | "active"
            | "inactive"
            | "archived"
            | "deleted"
            | "potential"
            | null
          dam_settings_updated_at: string | null
          dam_status:
            | "active"
            | "inactive"
            | "archived"
            | "deleted"
            | "potential"
            | null
          dam_status_changed_at: string | null
          dam_status_reason: string | null
          display_name: string | null
          id: string | null
          name: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      dam_factory_list: {
        Row: {
          code: string | null
          core_status:
            | "active"
            | "inactive"
            | "archived"
            | "deleted"
            | "potential"
            | null
          dam_status:
            | "active"
            | "inactive"
            | "archived"
            | "deleted"
            | "potential"
            | null
          dam_status_changed_at: string | null
          dam_status_reason: string | null
          display_name: string | null
          id: string | null
          name: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      dam_order_customer_settings: {
        Row: {
          customer_normalized: string | null
          suffix: string | null
          updated_at: string | null
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          customer_normalized?: string | null
          suffix?: string | null
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          customer_normalized?: string | null
          suffix?: string | null
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: []
      }
      dam_order_list: {
        Row: {
          actual_ship_date: string | null
          assortment_component_ordinal: number | null
          assortment_id: string | null
          assortment_parent_cases: number | null
          assortment_parent_key: string | null
          assortment_parent_quantity: number | null
          booking_state: string | null
          cancel_date: string | null
          cancel_raw: string | null
          cargo_forecast_date: string | null
          cargo_forecast_raw: string | null
          case_pack: number | null
          cases_error: string | null
          cases_reported: number | null
          close_tracking: boolean | null
          coldlion_import_po: string | null
          coldlion_quantity_ordered: number | null
          coldlion_source_id: string | null
          coldlion_unmatched: boolean | null
          company_id: string | null
          container_booking_group: string | null
          contractual_sample_reorder: boolean | null
          customer_name: string | null
          customer_po_number: string | null
          customer_suffix: string | null
          eta: string | null
          etd: string | null
          factory_id: string | null
          google_source_id: string | null
          item_description: string | null
          item_id: string | null
          item_link_missing: boolean | null
          item_link_type_mismatch: boolean | null
          item_name: string | null
          item_number: string | null
          item_style_number: string | null
          line_created_at: string | null
          line_number: string | null
          line_status: string | null
          line_updated_at: string | null
          line_void_reason: string | null
          line_voided_at: string | null
          master_data_customer: string | null
          master_data_default_vendor: string | null
          master_data_description: string | null
          master_data_license_status: string | null
          master_data_licensor: string | null
          master_data_match_status: string | null
          master_data_sample_vendor: string | null
          master_data_tracker_type: string | null
          mbl: string | null
          order_date: string | null
          order_depth_inches: number | null
          order_id: string | null
          order_line_id: string | null
          order_person: string | null
          order_status: string | null
          order_type: string | null
          order_void_reason: string | null
          order_voided_at: string | null
          order_window_date: string | null
          ordering_company: string | null
          product_workflow_source: string | null
          production_order_number: string | null
          professional_photos: string | null
          quantity_ordered: number | null
          quantity_shipped: number | null
          requested_ship_date: string | null
          sales_order_received_date: string | null
          sample_depth_inches: number | null
          sample_depth_raw: string | null
          sample_depth_source_row: number | null
          seal_container_date: string | null
          sent_po_date: string | null
          ship_to: string | null
          sku: string | null
          sku_normalized: string | null
          snapshot_contractual_sample_reorder: boolean | null
          snapshot_description: string | null
          snapshot_license_status: string | null
          snapshot_professional_photos: string | null
          snapshot_sku: string | null
          snapshot_source_row: string | null
          snapshot_style_type: string | null
          snapshot_test_report: string | null
          source_style_type: string | null
          start_ship_date: string | null
          start_ship_raw: string | null
          style_tracker_bridge_id: string | null
          style_tracker_row_id: string | null
          test_report: string | null
          unit_cost: number | null
          vendor_delivery_date: string | null
          vendor_name: string | null
          warehouse_date: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      dam_order_sample_depth: {
        Row: {
          customer_normalized: string | null
          depth_inches: number | null
          depth_raw: string | null
          sku_normalized: string | null
          source_row_number: number | null
          source_workbook_id: string | null
          updated_at: string | null
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          customer_normalized?: string | null
          depth_inches?: number | null
          depth_raw?: string | null
          sku_normalized?: string | null
          source_row_number?: number | null
          source_workbook_id?: string | null
          updated_at?: string | null
          updated_by?: string | null
        }
        Update: {
          customer_normalized?: string | null
          depth_inches?: number | null
          depth_raw?: string | null
          sku_normalized?: string | null
          source_row_number?: number | null
          source_workbook_id?: string | null
          updated_at?: string | null
          updated_by?: string | null
        }
        Relationships: []
      }
      dam_order_vendor_statistics: {
        Row: {
          activity_status: string | null
          closed_orders: number | null
          factory_id: string | null
          last_sent_po_date: string | null
          open_orders: number | null
          order_count: number | null
          vendor_name: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      global_search: {
        Row: {
          entity_type: string | null
          id: string | null
          source_table: string | null
          subtitle: string | null
          title: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      licensing_entity_candidates: {
        Row: {
          core_character_id: string | null
          core_franchise_id: string | null
          core_licensor_id: string | null
          core_property_id: string | null
          core_style_guide_id: string | null
          created_at: string | null
          dam_asset_id: string | null
          entity_kind: string | null
          has_resolution_reason: boolean | null
          is_ambiguous: boolean | null
          is_open: boolean | null
          needs_decision: boolean | null
          opa_evidence_readable: boolean | null
          opa_observation_count: number | null
          resolution_status: string | null
          resolved_at: string | null
          resolved_by: string | null
          source_id: string | null
          source_scope_by_licensor: Json | null
          source_system: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      licensing_relationship_candidates: {
        Row: {
          core_character_id: string | null
          core_franchise_id: string | null
          core_property_id: string | null
          core_style_guide_id: string | null
          created_at: string | null
          dam_asset_id: string | null
          eligible_for_match: boolean | null
          evidence_kind:
            | Database["core"]["Enums"]["relationship_evidence_kind"]
            | null
          has_resolution_reason: boolean | null
          has_source_evidence: boolean | null
          is_ambiguous: boolean | null
          is_direct_source_relationship: boolean | null
          is_open: boolean | null
          licensor_id: string | null
          needs_decision: boolean | null
          relationship_evidence_permitted: boolean | null
          relationship_kind: string | null
          resolution_status: string | null
          resolved_at: string | null
          resolved_by: string | null
          scope_row_count: number | null
          source_left_id: string | null
          source_purposes: string[] | null
          source_right_id: string | null
          source_system: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      licensing_resolution_queue: {
        Row: {
          is_ambiguous: boolean | null
          item_count: number | null
          item_kind: string | null
          latest_updated_at: string | null
          licensor_id: string | null
          oldest_created_at: string | null
          resolution_status: string | null
          scope_axis: string | null
          source_system: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      opa_disney_property: {
        Row: {
          licensed_property_id: number | null
          portal_operator: string | null
          property_name: string | null
          provenance_type: string | null
          resolution_status: string | null
          resolved_at: string | null
          resolved_studio: string | null
          source_system: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      opa_lucasfilm_property: {
        Row: {
          licensed_property_id: number | null
          portal_operator: string | null
          property_name: string | null
          provenance_type: string | null
          resolution_status: string | null
          resolved_at: string | null
          resolved_studio: string | null
          source_system: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      opa_marvel_property: {
        Row: {
          licensed_property_id: number | null
          portal_operator: string | null
          property_name: string | null
          provenance_type: string | null
          resolution_status: string | null
          resolved_at: string | null
          resolved_studio: string | null
          source_system: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      opa_property_character: {
        Row: {
          base_property_name_interpreted: string | null
          brand_property_id: number | null
          captured_at: string | null
          character_id: number | null
          character_name: string | null
          character_name_normalised_interpreted: string | null
          entitlement_scope: string | null
          licensed_property_id: number | null
          likeness_interpreted: string | null
          likeness_parse_confident: boolean | null
          line_of_business: string | null
          name_is_surname_first_interpreted: boolean | null
          property_name: string | null
          source_url: string | null
        }
        ComputedFields: never
        Insert: {
          base_property_name_interpreted?: never
          brand_property_id?: number | null
          captured_at?: string | null
          character_id?: number | null
          character_name?: string | null
          character_name_normalised_interpreted?: never
          entitlement_scope?: string | null
          licensed_property_id?: number | null
          likeness_interpreted?: never
          likeness_parse_confident?: never
          line_of_business?: string | null
          name_is_surname_first_interpreted?: never
          property_name?: string | null
          source_url?: string | null
        }
        Update: {
          base_property_name_interpreted?: never
          brand_property_id?: number | null
          captured_at?: string | null
          character_id?: number | null
          character_name?: string | null
          character_name_normalised_interpreted?: never
          entitlement_scope?: string | null
          licensed_property_id?: number | null
          likeness_interpreted?: never
          likeness_parse_confident?: never
          line_of_business?: string | null
          name_is_surname_first_interpreted?: never
          property_name?: string | null
          source_url?: string | null
        }
        Relationships: []
      }
      opa_property_reconciliation: {
        Row: {
          captured_at: string | null
          core_licensor_codes: string[] | null
          core_property_names: string[] | null
          entitlement_scope: string | null
          last_resolved_at: string | null
          licensed_property_id: number | null
          line_of_business: string | null
          matched_core_property_count: number | null
          matched_core_property_ids: string[] | null
          opa_character_count: number | null
          opa_property_name: string | null
          resolution_status: string | null
          unresolved_character_count: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      paul_frank_catalog_character_evidence: {
        Row: {
          candidate_id: string | null
          candidate_label: string | null
          evidence_kind: string | null
          file_id: string | null
          filename: string | null
          folder_id: string | null
          folder_path: string | null
          guide_id: string | null
          guide_label: string | null
          run_key: string | null
          status: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      paul_frank_catalog_files: {
        Row: {
          extension: string | null
          file_id: string | null
          filename: string | null
          folder_id: string | null
          folder_label: string | null
          folder_path: string | null
          guide_id: string | null
          guide_label: string | null
          run_key: string | null
          section: string | null
          size_label: string | null
          uploaded_at_label: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      pim_item_picker: {
        Row: {
          company_code: string | null
          description: string | null
          division_code: string | null
          is_current: boolean | null
          item_id: string | null
          item_number: string | null
          source_id: string | null
          source_system: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      plm_item_list: {
        Row: {
          dismissed: boolean | null
          division_code: string | null
          erp_updated_at: string | null
          id: string | null
          is_current: boolean | null
          item_description: string | null
          licensor_code: string | null
          mg_category: string | null
          mg01_code: string | null
          mg02_code: string | null
          mg03_code: string | null
          mg04_code: string | null
          mg05_code: string | null
          mg06_code: string | null
          prepack_code: string | null
          prepack_codes: Json | null
          property_code: string | null
          size_code: string | null
          source_id: string | null
          source_system: string | null
          style_number: string | null
          synced_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      plm_item_status: {
        Row: {
          company_name: string | null
          item_id: string | null
          item_number: string | null
          item_status: string | null
          licensing_milestone: string | null
          licensing_status: string | null
          licensor_name: string | null
          name: string | null
          production_order_line_id: string | null
          production_order_number: string | null
          production_status: string | null
          property_name: string | null
          quantity_ordered: number | null
          quantity_shipped: number | null
          style_number: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      pm_customer_list: {
        Row: {
          core_status:
            | "active"
            | "inactive"
            | "archived"
            | "deleted"
            | "potential"
            | null
          display_name: string | null
          id: string | null
          name: string | null
          pm_status:
            | "active"
            | "inactive"
            | "archived"
            | "deleted"
            | "potential"
            | null
          pm_status_changed_at: string | null
          pm_status_reason: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      pm_factory_list: {
        Row: {
          code: string | null
          core_status:
            | "active"
            | "inactive"
            | "archived"
            | "deleted"
            | "potential"
            | null
          display_name: string | null
          id: string | null
          name: string | null
          pm_status:
            | "active"
            | "inactive"
            | "archived"
            | "deleted"
            | "potential"
            | null
          pm_status_changed_at: string | null
          pm_status_reason: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      pm_product_assets: {
        Row: {
          asset_id: string | null
          asset_title: string | null
          design_id: string | null
          design_title: string | null
          filename: string | null
          link_confidence:
            | "verified"
            | "probable"
            | "possible"
            | "unmatched"
            | "rejected"
            | null
          product_code: string | null
          product_id: string | null
          product_name: string | null
          relative_path: string | null
          style_group_id: string | null
          style_group_sku: string | null
          style_group_title: string | null
          thumbnail_url: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      pm_product_board: {
        Row: {
          blocker_reason: string | null
          brand_assurance_number: string | null
          business_unit: string | null
          buyer_contact_id: string | null
          buyer_name: string | null
          clickup_creator_id: string | null
          clickup_creator_name: string | null
          clickup_folder_id: string | null
          clickup_folder_name: string | null
          clickup_list_id: string | null
          clickup_list_name: string | null
          clickup_orderindex: string | null
          clickup_parent_id: string | null
          clickup_space_id: string | null
          clickup_space_name: string | null
          clickup_status: string | null
          clickup_status_color: string | null
          clickup_status_order: number | null
          clickup_status_type: string | null
          clickup_task_id: string | null
          clickup_time_estimate_ms: number | null
          closure_reason: string | null
          code: string | null
          company_id: string | null
          company_name: string | null
          cover_url: string | null
          created_at: string | null
          department: string | null
          description: string | null
          factory_id: string | null
          factory_name: string | null
          id: string | null
          licensor_id: string | null
          licensor_name: string | null
          lifecycle_status: string | null
          name: string | null
          next_action: string | null
          next_owner_name: string | null
          next_owner_role_name: string | null
          on_shelf_date: string | null
          pi_status: string | null
          plm_item_id: string | null
          plm_item_number: string | null
          pps_requested_date: string | null
          product_type_id: string | null
          product_type_name: string | null
          project_id: string | null
          project_title: string | null
          property_id: string | null
          property_name: string | null
          risk_level: string | null
          stage: string | null
          status: string | null
          updated_at: string | null
          waiting_on: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      pmt_assets: {
        Row: {
          asset_id: string | null
          asset_name: string | null
          asset_version: number | null
          brand_names: string[] | null
          capture_id: string | null
          character_names: string[] | null
          content_size_bytes: number | null
          content_type: string | null
          date_imported: string | null
          date_last_updated: string | null
          franchise_names: string[] | null
          mime_type: string | null
          property_names: string[] | null
          style_guide_names: string[] | null
        }
        ComputedFields: never
        Relationships: []
      }
      pmt_authorized_title_summary: {
        Row: {
          absent_from_current_portal_view: boolean | null
          authorized_title_key: string | null
          authorized_title_name: string | null
          capture_id: string | null
          capture_status: string | null
          full_metadata_count: number | null
          notes: string | null
          resolved_property_count: number | null
          unique_asset_count: number | null
          zero_count_meaning: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      pmt_capture_health: {
        Row: {
          actual: number | null
          anomaly_count: number | null
          capture_id: string | null
          capture_kind: string | null
          check_passed: boolean | null
          completed_at: string | null
          detail: string | null
          expected_count: number | null
          failure_count: number | null
          failure_message: string | null
          manifest_sha256: string | null
          population: string | null
          private_source_commit: string | null
          started_at: string | null
          status: string | null
          validated_at: string | null
          validation_passed: boolean | null
        }
        ComputedFields: never
        Relationships: []
      }
      pmt_characters: {
        Row: {
          asset_count: number | null
          capture_id: string | null
          character_name: string | null
          character_source_id: string | null
          core_character_id: string | null
          explicit_property_names: string[] | null
          resolution_reason: string | null
          resolution_status: string | null
          resolved_at: string | null
          style_guide_names: string[] | null
        }
        ComputedFields: never
        Relationships: []
      }
      pmt_latest_capture: {
        Row: {
          anomaly_count: number | null
          capture_id: string | null
          captured_by: string | null
          completed_at: string | null
          entitlement_scope: string | null
          library_name: string | null
          licensed_property_selection_count: number | null
          licensed_title_count: number | null
          manifest_sha256: string | null
          metadata_batch_count: number | null
          notes: string | null
          portal_global_asset_count: number | null
          private_source_commit: string | null
          property_result_row_count: number | null
          source_system: string | null
          source_url: string | null
          started_at: string | null
          unique_asset_count: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      pmt_properties: {
        Row: {
          asset_count: number | null
          business_title_names: string[] | null
          capture_id: string | null
          character_count: number | null
          core_property_id: string | null
          franchise_link_is_a_direct_source_relationship: boolean | null
          franchise_names_cooccurrence_evidence_only: string[] | null
          is_licensed_selection: boolean | null
          property_name: string | null
          property_source_id: string | null
          resolution_reason: string | null
          resolution_status: string | null
          resolved_at: string | null
          style_guide_count: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      pmt_property_franchise_evidence: {
        Row: {
          authority_warning: string | null
          capture_id: string | null
          evidence_asset_count: number | null
          evidence_kind: string | null
          franchise_name: string | null
          franchise_source_id: string | null
          is_direct_source_relationship: boolean | null
          property_name: string | null
          property_source_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      pmt_style_guides: {
        Row: {
          asset_count: number | null
          capture_id: string | null
          captured_at: string | null
          character_count: number | null
          paramount_term: string | null
          property_names: string[] | null
          style_guide_name: string | null
          style_guide_source_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      property_names: {
        Row: {
          code: string | null
          description_name: string | null
          display_name: string | null
          id: string | null
          licensor_code: string | null
          licensor_name: string | null
          name: string | null
          nickname: string | null
          short_name: string | null
          status:
            | "active"
            | "inactive"
            | "archived"
            | "deleted"
            | "potential"
            | null
          submission_property_id: string | null
          submission_property_name: string | null
          submission_source: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      sabr_catalog_characters: {
        Row: {
          art_styles_2026: string | null
          art_styles_2027: string | null
          asset_count_2026: number | null
          asset_count_2027: number | null
          authoritative: boolean | null
          character_key: string | null
          character_name: string | null
          engagement_rank_2026_12: number | null
          has_2026_art: boolean | null
          has_2027_art: boolean | null
          in_style_guide_2027_pdf: boolean | null
          pdf_rarity_tier_example: string | null
          run_key: string | null
          seasons_2027: string | null
          strongest_evidence: string | null
          total_asset_count: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      sabr_catalog_files: {
        Row: {
          art_style: string | null
          category: string | null
          effects: string | null
          era: string | null
          file_name: string | null
          mtime_utc: string | null
          nas_relative_path: string | null
          parse_status: string | null
          parsed_character_name: string | null
          pose_and_angle: string | null
          run_key: string | null
          season: string | null
          size_bytes: number | null
          style_guide_group: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      sabr_style_guide_rules: {
        Row: {
          actual_counts: Json | null
          captured_at: string | null
          nas_host: string | null
          nas_root: string | null
          run_key: string | null
          source_version: string | null
          style_guide_2027_rules: Json | null
        }
        ComputedFields: never
        Insert: {
          actual_counts?: Json | null
          captured_at?: string | null
          nas_host?: string | null
          nas_root?: string | null
          run_key?: string | null
          source_version?: string | null
          style_guide_2027_rules?: Json | null
        }
        Update: {
          actual_counts?: Json | null
          captured_at?: string | null
          nas_host?: string | null
          nas_root?: string | null
          run_key?: string | null
          source_version?: string | null
          style_guide_2027_rules?: Json | null
        }
        Relationships: []
      }
      source_capture_inventory: {
        Row: {
          carries_resolution: boolean | null
          count_basis: string | null
          count_note: string | null
          latest_complete_row_count: number | null
          latest_complete_status: string | null
          retained_row_count: number | null
          row_count: number | null
          source_system: string | null
          table_comment: string | null
          table_name: unknown
        }
        ComputedFields: never
        Relationships: []
      }
      source_resolution: {
        Row: {
          core_character_id: string | null
          core_franchise_id: string | null
          core_licensor_id: string | null
          core_property_id: string | null
          core_style_guide_id: string | null
          dam_asset_id: string | null
          entity_kind: string | null
          resolution_reason: string | null
          resolution_status: string | null
          resolved_at: string | null
          resolved_by: string | null
          source_id: string | null
          source_system: string | null
          target_missing: boolean | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          core_character_id?: string | null
          core_franchise_id?: string | null
          core_licensor_id?: string | null
          core_property_id?: string | null
          core_style_guide_id?: string | null
          dam_asset_id?: string | null
          entity_kind?: string | null
          resolution_reason?: string | null
          resolution_status?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          source_id?: string | null
          source_system?: string | null
          target_missing?: never
          updated_at?: string | null
        }
        Update: {
          core_character_id?: string | null
          core_franchise_id?: string | null
          core_licensor_id?: string | null
          core_property_id?: string | null
          core_style_guide_id?: string | null
          dam_asset_id?: string | null
          entity_kind?: string | null
          resolution_reason?: string | null
          resolution_status?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          source_id?: string | null
          source_system?: string | null
          target_missing?: never
          updated_at?: string | null
        }
        Relationships: []
      }
      style_tracker_staged_product_depth: {
        Row: {
          label: string | null
          product_depth_id: string | null
          selectable: boolean | null
          tracker_row_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      wb_canonical_relationship_candidates: {
        Row: {
          assertion_type: string | null
          canonical_property_id: string | null
          edge_kind: string | null
          evidence_hash: string | null
          evidence_source: string | null
          observed_at: string | null
          source_entity_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      wb_durable_entity_lifecycle_verification: {
        Row: {
          contract_ok: boolean | null
        }
        ComputedFields: never
        Relationships: []
      }
      wb_inferred_franchise_character: {
        Row: {
          character_fallback_key: string | null
          character_id: string | null
          character_source_id: string | null
          character_source_namespace: string | null
          evidence_strength: string | null
          evidence_type: string | null
          first_seen_at: string | null
          franchise_fallback_key: string | null
          franchise_id: string | null
          franchise_source_id: string | null
          franchise_source_namespace: string | null
          is_direct: boolean | null
          last_seen_at: string | null
          support_asset_count: number | null
          support_ratio: number | null
          via_asset_count: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      wb_inferred_franchise_property: {
        Row: {
          evidence_strength: string | null
          evidence_type: string | null
          first_seen_at: string | null
          franchise_fallback_key: string | null
          franchise_id: string | null
          franchise_source_id: string | null
          franchise_source_namespace: string | null
          is_direct: boolean | null
          last_seen_at: string | null
          property_fallback_key: string | null
          property_id: string | null
          property_source_id: string | null
          property_source_namespace: string | null
          support_asset_count: number | null
          support_ratio: number | null
          via_asset_count: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      wb_inferred_franchise_style_guide: {
        Row: {
          evidence_strength: string | null
          evidence_type: string | null
          first_seen_at: string | null
          franchise_fallback_key: string | null
          franchise_id: string | null
          franchise_source_id: string | null
          franchise_source_namespace: string | null
          is_direct: boolean | null
          last_seen_at: string | null
          style_guide_fallback_key: string | null
          style_guide_id: string | null
          style_guide_source_id: string | null
          style_guide_source_namespace: string | null
          support_asset_count: number | null
          support_ratio: number | null
          via_asset_count: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      wb_inferred_property_character: {
        Row: {
          character_fallback_key: string | null
          character_id: string | null
          character_source_id: string | null
          character_source_namespace: string | null
          evidence_strength: string | null
          evidence_type: string | null
          first_seen_at: string | null
          is_direct: boolean | null
          last_seen_at: string | null
          property_fallback_key: string | null
          property_id: string | null
          property_source_id: string | null
          property_source_namespace: string | null
          support_asset_count: number | null
          support_ratio: number | null
          via_asset_count: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      wb_inferred_style_guide_character: {
        Row: {
          character_fallback_key: string | null
          character_id: string | null
          character_source_id: string | null
          character_source_namespace: string | null
          evidence_strength: string | null
          evidence_type: string | null
          first_seen_at: string | null
          is_direct: boolean | null
          last_seen_at: string | null
          style_guide_fallback_key: string | null
          style_guide_id: string | null
          style_guide_source_id: string | null
          style_guide_source_namespace: string | null
          support_asset_count: number | null
          support_ratio: number | null
          via_asset_count: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      wb_inferred_style_guide_property: {
        Row: {
          evidence_strength: string | null
          evidence_type: string | null
          first_seen_at: string | null
          is_direct: boolean | null
          last_seen_at: string | null
          property_fallback_key: string | null
          property_id: string | null
          property_source_id: string | null
          property_source_namespace: string | null
          style_guide_fallback_key: string | null
          style_guide_id: string | null
          style_guide_source_id: string | null
          style_guide_source_namespace: string | null
          support_asset_count: number | null
          support_ratio: number | null
          via_asset_count: number | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      clickup_task_sync_run_list: {
        Args: { p_limit?: number }
        Returns: unknown[]
        SetofOptions: {
          from: "*"
          to: "sync_run"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      coldlion_licensor_property_run_list: {
        Args: { p_limit?: number }
        Returns: unknown[]
        SetofOptions: {
          from: "*"
          to: "sync_run"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      coldlion_parallel_observation_list: {
        Args: { p_limit?: number }
        Returns: unknown[]
        SetofOptions: {
          from: "*"
          to: "taxonomy_parallel_observation"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      coldlion_promotion_audit_list: {
        Args: { p_limit?: number }
        Returns: unknown[]
        SetofOptions: {
          from: "*"
          to: "coldlion_promotion_audit"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      coldlion_promotion_quarantine_list: {
        Args: { p_limit?: number }
        Returns: unknown[]
        SetofOptions: {
          from: "*"
          to: "coldlion_promotion_quarantine"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      crm_admin_access_history: { Args: { p_limit?: number }; Returns: Json }
      crm_admin_assign_departments: {
        Args: { p_department_ids: string[]; p_profile_id: string }
        Returns: number
      }
      crm_admin_department_assignments: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      crm_admin_role_list: { Args: Record<PropertyKey, never>; Returns: Json }
      crm_admin_set_app_access: {
        Args: { p_app: string; p_enabled: boolean; p_profile_id: string }
        Returns: Json
      }
      crm_admin_set_department_salespeople: {
        Args: { p_department_ids: string[]; p_profile_ids: string[] }
        Returns: number
      }
      crm_admin_set_user_roles: {
        Args: { p_profile_id: string; p_roles: string[] }
        Returns: Json
      }
      crm_admin_set_user_status: {
        Args: { p_profile_id: string; p_status: string }
        Returns: Json
      }
      crm_admin_user_directory: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      crm_admin_user_list: { Args: Record<PropertyKey, never>; Returns: Json }
      crm_archive_contact: {
        Args: { p_contact_id: string }
        Returns: undefined
      }
      crm_archive_customer: {
        Args: { p_customer_id: string }
        Returns: undefined
      }
      crm_archive_opportunity: {
        Args: { p_opportunity_id: string }
        Returns: undefined
      }
      crm_create_contact: {
        Args: {
          p_company_id?: string
          p_crm_department_id?: string
          p_email?: string
          p_full_name: string
          p_job_title?: string
          p_phone?: string
          p_scope?: string
        }
        Returns: string
      }
      crm_create_customer: {
        Args: {
          p_chain_type?: string
          p_customer_status?: string
          p_display_name?: string
          p_domain: string
          p_name: string
          p_routing_aliases?: string
        }
        Returns: Database["core"]["Tables"]["customer"]["Row"]
        SetofOptions: {
          from: "*"
          to: "customer"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      crm_create_opportunity: {
        Args: {
          p_close_date?: string
          p_company_id: string
          p_contact_id?: string
          p_department_id?: string
          p_estimated_value?: number
          p_name: string
          p_stage?: string
        }
        Returns: unknown
        SetofOptions: {
          from: "*"
          to: "opportunity"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      crm_customer_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          contact_count: number
          customer_id: string
          program_count: number
        }[]
      }
      crm_customer_logo_url: {
        Args: { p_import_logo_url: string; p_metadata: Json }
        Returns: string
      }
      crm_customer_segment_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          active: number
          all: number
          dismissed: number
          triage: number
        }[]
      }
      crm_customer_segment_list: {
        Args: { p_limit?: number; p_segment?: string }
        Returns: {
          account_owner_profile_id: string
          chain_type: string
          company_type: string
          customer_status: string
          display_name: string
          domain: string
          id: string
          is_potential: boolean
          logo_url: string
          name: string
          primary_salesperson_profile_id: string
          routing_aliases: string
          so_patterns: string
          status: string
          updated_at: string
        }[]
      }
      crm_email_routing_recent: {
        Args: { p_limit?: number }
        Returns: {
          body_preview: string
          company_id: string
          company_name: string
          department_id: string
          department_name: string
          detected_po_numbers: string
          detected_so_numbers: string
          id: string
          opportunity_id: string
          opportunity_name: string
          opportunity_stage: string
          received_at: string
          recipients: string
          routing_method: string
          routing_status: string
          sender: string
          subject: string
          updated_at: string
        }[]
      }
      crm_email_routing_segment_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          all: number
          company: number
          department: number
          program: number
          triage: number
        }[]
      }
      crm_email_routing_stage_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          needs_company: number
          needs_department: number
          needs_program: number
          routed: number
          skipped: number
          total: number
        }[]
      }
      crm_email_routing_stage_page: {
        Args: { p_limit?: number; p_offset?: number; p_stage?: string }
        Returns: {
          body_preview: string
          company_id: string
          company_name: string
          department_id: string
          department_name: string
          detected_po_numbers: string
          detected_so_numbers: string
          id: string
          opportunity_id: string
          opportunity_name: string
          opportunity_stage: string
          received_at: string
          recipients: string
          routing_method: string
          routing_status: string
          sender: string
          subject: string
          updated_at: string
        }[]
      }
      crm_emails_for_count: {
        Args: {
          p_company_id?: string
          p_opportunity_id?: string
          p_sender?: string
        }
        Returns: number
      }
      crm_emails_for_page: {
        Args: {
          p_company_id?: string
          p_limit?: number
          p_offset?: number
          p_opportunity_id?: string
          p_sender?: string
        }
        Returns: {
          body_preview: string
          company_id: string
          company_name: string
          department_id: string
          department_name: string
          detected_po_numbers: string
          detected_so_numbers: string
          id: string
          opportunity_id: string
          opportunity_name: string
          opportunity_stage: string
          received_at: string
          recipients: string
          routing_method: string
          routing_status: string
          sender: string
          subject: string
          updated_at: string
        }[]
      }
      crm_import_buyer_department: {
        Args: {
          p_company_id: string
          p_contact_id: string
          p_department_id: string
          p_expected_department_id?: string
        }
        Returns: Database["core"]["Tables"]["contact"]["Row"]
        SetofOptions: {
          from: "*"
          to: "contact"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      crm_merge_contacts: {
        Args: { p_drop_id: string; p_keep_id: string }
        Returns: string
      }
      crm_overview_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          contacts: number
          customers: number
          meetings: number
          open_opportunities: number
          open_tasks: number
          pending_approvals: number
        }[]
      }
      crm_overview_email_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          company_dept: number
          company_only: number
          needs_routing: number
          no_company: number
          other: number
          routed: number
          skipped: number
          total: number
          unrouted: number
        }[]
      }
      crm_overview_email_volume: {
        Args: { p_weeks?: number }
        Returns: {
          ingested: number
          routed: number
          week_start: string
        }[]
      }
      crm_overview_pending_approvals: {
        Args: { p_limit?: number }
        Returns: {
          id: string
          name: string
          opportunity_id: string
          opportunity_name: string
          property_name: string
          stage: string
        }[]
      }
      crm_overview_pipeline_stages: {
        Args: Record<PropertyKey, never>
        Returns: {
          count: number
          stage: string
        }[]
      }
      crm_overview_recent_meetings: {
        Args: { p_limit?: number }
        Returns: {
          company_id: string
          company_name: string
          date: string
          id: string
          name: string
        }[]
      }
      crm_overview_recent_unrouted: {
        Args: { p_limit?: number }
        Returns: {
          id: string
          routing_status: string
          sender: string
          subject: string
        }[]
      }
      crm_set_customer_logo: {
        Args: { p_customer_id: string; p_logo_url?: string }
        Returns: Database["core"]["Tables"]["customer"]["Row"]
        SetofOptions: {
          from: "*"
          to: "customer"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      crm_set_opportunity_stage: {
        Args: { p_opportunity_id: string; p_stage: string }
        Returns: unknown
        SetofOptions: {
          from: "*"
          to: "opportunity"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      crm_set_prospect_enabled: {
        Args: { p_customer_id: string; p_enabled: boolean }
        Returns: Database["core"]["Tables"]["customer"]["Row"]
        SetofOptions: {
          from: "*"
          to: "customer"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      crm_update_account: {
        Args: {
          p_chain_type?: string
          p_company_id: string
          p_customer_status?: string
          p_domain?: string
          p_name?: string
          p_routing_aliases?: string
          p_so_patterns?: string
        }
        Returns: Database["core"]["Tables"]["customer"]["Row"]
        SetofOptions: {
          from: "*"
          to: "customer"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      crm_update_contact: {
        Args: {
          p_clear_company?: boolean
          p_clear_contact_type?: boolean
          p_clear_crm_department?: boolean
          p_clear_email?: boolean
          p_clear_job_title?: boolean
          p_clear_phone?: boolean
          p_clear_scope?: boolean
          p_company_id?: string
          p_contact_id: string
          p_contact_type?: string
          p_crm_department_id?: string
          p_email?: string
          p_first_name?: string
          p_full_name?: string
          p_job_title?: string
          p_last_name?: string
          p_phone?: string
          p_scope?: string
        }
        Returns: Database["core"]["Tables"]["contact"]["Row"]
        SetofOptions: {
          from: "*"
          to: "contact"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      crm_update_customer: {
        Args: {
          p_chain_type?: string
          p_clear_domain?: boolean
          p_customer_id: string
          p_customer_status?: string
          p_display_name?: string
          p_domain?: string
          p_name?: string
          p_routing_aliases?: string
          p_so_patterns?: string
        }
        Returns: Database["core"]["Tables"]["customer"]["Row"]
        SetofOptions: {
          from: "*"
          to: "customer"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      crm_update_ingested_domain: {
        Args: { p_ingested_domain_id: string; p_status?: string }
        Returns: unknown
        SetofOptions: {
          from: "*"
          to: "ingested_domain"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      current_user_profile: { Args: Record<PropertyKey, never>; Returns: Json }
      dam_production_orders_for_sku: {
        Args: { p_sku: string }
        Returns: {
          customer_name: string
          due_date: string
          order_date: string
          production_order_id: string
          production_order_number: string
          quantity: number
          status: string
          updated_at: string
        }[]
      }
      dam_publish_character_usage: { Args: { p_rows: Json }; Returns: number }
      db_data_admin_audit_list: {
        Args: {
          p_action?: string
          p_actor_profile_id?: string
          p_cursor?: string
          p_entity_id?: string
          p_entity_type?: string
          p_page_size?: number
          p_since?: string
          p_until?: string
        }
        Returns: Json
      }
      db_data_admin_channel_list: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      db_data_admin_customer_detail: { Args: { p_id: string }; Returns: Json }
      db_data_admin_customer_list: {
        Args: {
          p_app?: string
          p_app_status?: string
          p_channel_id?: string
          p_cursor?: string
          p_include_inactive?: boolean
          p_page_size?: number
          p_search?: string
          p_sort?: string
          p_sort_dir?: string
          p_status?: string
        }
        Returns: Json
      }
      db_data_admin_decide_property_match: {
        Args: {
          p_client_request_id: string
          p_decision: string
          p_decision_reason: string
          p_licensed_property_ids: number[]
          p_resolution_id: string
        }
        Returns: Json
      }
      db_data_admin_grid_state_get: {
        Args: { p_entity_type: string; p_view_key: string }
        Returns: Json
      }
      db_data_admin_grid_state_upsert: {
        Args: {
          p_entity_type: string
          p_expected_version?: number
          p_state: Json
          p_view_key: string
        }
        Returns: Json
      }
      db_data_admin_licensor_property_list: {
        Args: {
          p_cursor?: string
          p_include_inactive?: boolean
          p_page_size?: number
          p_search?: string
        }
        Returns: Json
      }
      db_data_admin_licensor_property_tree: {
        Args: {
          p_cursor?: string
          p_include_inactive?: boolean
          p_page_size?: number
          p_search?: string
        }
        Returns: Json
      }
      db_data_admin_merge_customer: {
        Args: {
          p_loser_id: string
          p_operation_id: string
          p_preview_token: string
          p_reason: string
          p_resolutions?: Json
          p_survivor_id: string
        }
        Returns: Json
      }
      db_data_admin_merge_vendor: {
        Args: {
          p_loser_id: string
          p_operation_id: string
          p_preview_token: string
          p_reason: string
          p_resolutions?: Json
          p_survivor_id: string
        }
        Returns: Json
      }
      db_data_admin_preview_customer_merge: {
        Args: { p_loser_id: string; p_survivor_id: string }
        Returns: Json
      }
      db_data_admin_preview_vendor_merge: {
        Args: { p_loser_id: string; p_survivor_id: string }
        Returns: Json
      }
      db_data_admin_product_depth_list: {
        Args: {
          p_include_inactive?: boolean
          p_page_size?: number
          p_search?: string
        }
        Returns: Json
      }
      db_data_admin_property_match_queue: {
        Args: { p_cursor?: string; p_page_size?: number; p_search?: string }
        Returns: Json
      }
      db_data_admin_scraped_properties: {
        Args: { p_cursor?: string; p_page_size?: number; p_search?: string }
        Returns: Json
      }
      db_data_admin_scraped_source_inventory: {
        Args: {
          p_cursor?: string
          p_entity_kind: string
          p_page_size?: number
          p_search?: string
        }
        Returns: Json
      }
      db_data_admin_set_product_depth_status: {
        Args: {
          p_depth_id: string
          p_expected_updated_at: string
          p_operation_id: string
          p_reason: string
          p_status: string
        }
        Returns: Json
      }
      db_data_admin_set_property_status: {
        Args: {
          p_expected_updated_at: string
          p_operation_id: string
          p_property_id: string
          p_reason: string
          p_status: string
        }
        Returns: Json
      }
      db_data_admin_update_customer: {
        Args: {
          p_app?: string
          p_app_status?: string
          p_channel_ids?: string[]
          p_customer_id: string
          p_display_name?: string
          p_expected_updated_at: string
          p_operation_id: string
          p_reason: string
          p_status?: string
        }
        Returns: Json
      }
      db_data_admin_update_vendor: {
        Args: {
          p_app?: string
          p_app_status?: string
          p_display_name?: string
          p_expected_updated_at: string
          p_operation_id: string
          p_reason: string
          p_status?: string
          p_vendor_id: string
        }
        Returns: Json
      }
      db_data_admin_upsert_product_depth: {
        Args: {
          p_code: string
          p_depth_id?: string
          p_expected_updated_at?: string
          p_label: string
          p_operation_id: string
          p_reason: string
        }
        Returns: Json
      }
      db_data_admin_vendor_detail: { Args: { p_id: string }; Returns: Json }
      db_data_admin_vendor_list: {
        Args: {
          p_app?: string
          p_app_status?: string
          p_cursor?: string
          p_include_inactive?: boolean
          p_page_size?: number
          p_search?: string
          p_sort?: string
          p_sort_dir?: string
          p_status?: string
        }
        Returns: Json
      }
      dflow_admin_access_history: {
        Args: { p_actor_profile_id: string; p_limit?: number }
        Returns: Json
      }
      dflow_admin_actor_profile_id: {
        Args: { p_email: string }
        Returns: string
      }
      dflow_admin_role_list: {
        Args: { p_actor_profile_id: string }
        Returns: Json
      }
      dflow_admin_set_app_access: {
        Args: {
          p_actor_profile_id: string
          p_app: string
          p_enabled: boolean
          p_profile_id: string
        }
        Returns: Json
      }
      dflow_admin_set_user_roles: {
        Args: {
          p_actor_profile_id: string
          p_profile_id: string
          p_roles: string[]
        }
        Returns: Json
      }
      dflow_admin_set_user_status: {
        Args: {
          p_actor_profile_id: string
          p_profile_id: string
          p_status: string
        }
        Returns: Json
      }
      dflow_admin_user_directory: {
        Args: { p_actor_profile_id: string }
        Returns: Json
      }
      import_licensor_catalog_delta: {
        Args: { p_capture: Json }
        Returns: Json
      }
      import_paul_frank_catalog: { Args: { p_capture: Json }; Returns: Json }
      import_sabr_catalog: { Args: { p_capture: Json }; Returns: Json }
      mg06_site_path: {
        Args: { p_licensor_site: string; p_property_id: string }
        Returns: {
          site_character_id: string
          site_character_name: string
          site_property_id: string
          site_property_name: string
        }[]
      }
      oracle_user_directory: {
        Args: Record<PropertyKey, never>
        Returns: {
          email: string
          lastname: string
          level: string
          name: string
          office_location: string
          roles: string[]
          status: string
          user_id: number
        }[]
      }
      pm_accept_activity_triage: {
        Args: {
          p_due_at?: string
          p_notes?: string
          p_title?: string
          p_triage_id: string
          p_type?: string
        }
        Returns: Json
      }
      pm_account_page: {
        Args: {
          p_after_id?: string
          p_after_name?: string
          p_business_unit: string
          p_limit?: number
          p_search?: string
        }
        Returns: {
          buyers: Json
          core_status: string
          id: string
          name: string
          order_count: number
          project_count: number
        }[]
      }
      pm_add_product_comment: {
        Args: {
          p_body: string
          p_client_operation_id?: string
          p_product_id: string
        }
        Returns: Json
      }
      pm_begin_activity_triage: {
        Args: {
          p_comment_id: string
          p_contract_version: string
          p_envelope?: Json
          p_input_digest: string
          p_input_key_version: string
          p_model: string
          p_signature?: string
        }
        Returns: Json
      }
      pm_cancel_product_comment_reservation: {
        Args: { p_recovery_handle: string }
        Returns: Json
      }
      pm_complete_activity_triage: {
        Args: {
          p_action_label: string
          p_envelope?: Json
          p_lease_token_hash: string
          p_result_payload?: Json
          p_signature?: string
          p_triage_id: string
          p_usage_payload?: Json
        }
        Returns: Json
      }
      pm_create_decision: {
        Args: { p_notes?: string; p_product_id: string; p_type: string }
        Returns: Json
      }
      pm_create_dependency: {
        Args: { p_product_id: string; p_title: string }
        Returns: Json
      }
      pm_create_reminder: {
        Args: { p_due_at?: string; p_product_id: string; p_title: string }
        Returns: Json
      }
      pm_department_handoffs: {
        Args: { p_business_unit: string; p_limit?: number; p_since?: string }
        Returns: {
          changed_at: string
          from_stage_id: string
          from_stage_name: string
          id: string
          product_id: string
          product_name: string
          to_stage_id: string
          to_stage_name: string
        }[]
      }
      pm_department_report: { Args: { p_business_unit: string }; Returns: Json }
      pm_design_collection_page: {
        Args: {
          p_after_id?: string
          p_after_updated_at?: string
          p_business_unit: string
          p_limit?: number
          p_search?: string
        }
        Returns: {
          company_id: string
          id: string
          metadata: Json
          name: string
          project_count: number
          season: string
          status: string
          updated_at: string
        }[]
      }
      pm_design_page: {
        Args: {
          p_after_id?: string
          p_after_updated_at?: string
          p_business_unit: string
          p_limit?: number
          p_search?: string
        }
        Returns: {
          id: string
          metadata: Json
          nas_path: string
          product_count: number
          status: string
          thumbnail_url: string
          title: string
          updated_at: string
        }[]
      }
      pm_dismiss_activity_triage: {
        Args: { p_triage_id: string }
        Returns: Json
      }
      pm_fail_activity_triage: {
        Args: {
          p_envelope?: Json
          p_error_code: string
          p_lease_token_hash: string
          p_signature?: string
          p_triage_id: string
        }
        Returns: Json
      }
      pm_get_activity_triage: { Args: { p_comment_id: string }; Returns: Json }
      pm_list_active_jev_triage: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      pm_list_reviewed_jev_triage: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      pm_my_reminder_page: {
        Args: { p_business_unit: string; p_limit?: number }
        Returns: {
          body: string
          created_at: string
          id: string
          payload: Json
          profile_id: string
          read_at: string
          target_id: string
          target_table: string
          title: string
        }[]
      }
      pm_my_revision_page: {
        Args: { p_business_unit: string; p_limit?: number }
        Returns: {
          body: string
          id: string
          metadata: Json
          product_id: string
          requested_at: string
          requested_by_profile_id: string
          resolved_at: string
          status: string
          submission_id: string
        }[]
      }
      pm_my_work_page: {
        Args: {
          p_after_id?: string
          p_after_updated_at?: string
          p_business_unit: string
          p_limit?: number
          p_role_id?: string
        }
        Returns: {
          buyer_contact_id: string
          company_id: string
          cover_url: string
          design_id: string
          factory_id: string
          id: string
          licensor_id: string
          lifecycle_status: string
          metadata: Json
          name: string
          product_type_id: string
          project_id: string
          property_id: string
          stage: string
          status: string
          updated_at: string
        }[]
      }
      pm_notes_page: {
        Args: {
          p_before_created_at?: string
          p_before_id?: string
          p_before_kind?: string
          p_business_unit: string
          p_limit?: number
          p_search?: string
          p_since?: string
        }
        Returns: {
          author: string
          body: string
          created_at: string
          id: string
          kind: string
          target: string
        }[]
      }
      pm_order_page: {
        Args: {
          p_after_id?: string
          p_after_updated_at?: string
          p_business_unit: string
          p_limit?: number
          p_search?: string
        }
        Returns: {
          company_id: string
          id: string
          metadata: Json
          notes: string
          order_date: string
          order_number: string
          product_id: string
          status: string
          updated_at: string
        }[]
      }
      pm_patch_product_metadata: {
        Args: {
          p_expected_updated_at?: string
          p_patch: Json
          p_product_id: string
        }
        Returns: {
          id: string
          metadata: Json
          updated_at: string
        }[]
      }
      pm_people_workload_page: {
        Args: {
          p_after_id?: string
          p_after_name?: string
          p_business_unit: string
          p_limit?: number
          p_search?: string
        }
        Returns: {
          assignments: number
          avatar_url: string
          display_name: string
          email: string
          id: string
          reminders: number
          revisions: number
          status: string
        }[]
      }
      pm_pipeline_count: {
        Args: {
          p_business_unit: string
          p_licensor_ids?: string[]
          p_lifecycle_states?: string[]
          p_list_names?: string[]
          p_search?: string
        }
        Returns: number
      }
      pm_pipeline_list_facets: {
        Args: { p_business_unit: string }
        Returns: {
          folder_name: string
          list_name: string
          product_count: number
        }[]
      }
      pm_pipeline_page: {
        Args: {
          p_after_id?: string
          p_after_updated_at?: string
          p_business_unit: string
          p_licensor_ids?: string[]
          p_lifecycle_states?: string[]
          p_limit?: number
          p_list_names?: string[]
          p_search?: string
        }
        Returns: {
          blocker_reason: string
          brand_assurance_number: string
          business_unit: string
          buyer_contact_id: string
          buyer_name: string
          clickup_folder_name: string
          clickup_list_name: string
          clickup_orderindex: string
          clickup_parent_id: string
          clickup_status: string
          clickup_status_color: string
          clickup_status_order: number
          clickup_status_type: string
          clickup_task_id: string
          clickup_time_estimate_ms: number
          closure_reason: string
          code: string
          company_id: string
          company_name: string
          cover_url: string
          created_at: string
          description: string
          factory_id: string
          factory_name: string
          id: string
          licensor_id: string
          licensor_name: string
          lifecycle_status: string
          name: string
          next_action: string
          next_owner_name: string
          next_owner_role_name: string
          on_shelf_date: string
          pi_status: string
          plm_item_id: string
          plm_item_number: string
          pps_requested_date: string
          product_type_id: string
          product_type_name: string
          project_id: string
          project_title: string
          property_id: string
          property_name: string
          risk_level: string
          stage: string
          status: string
          updated_at: string
          waiting_on: string
        }[]
      }
      pm_project_page: {
        Args: {
          p_after_id?: string
          p_after_updated_at?: string
          p_business_unit: string
          p_limit?: number
          p_search?: string
        }
        Returns: {
          brief: string
          business_unit: string
          collection_name: string
          company_id: string
          company_name: string
          contact_id: string
          contact_name: string
          design_collection_id: string
          id: string
          on_shelf_date: string
          pps_requested_date: string
          product_count: number
          restrictions: string
          status: string
          title: string
          updated_at: string
        }[]
      }
      pm_record_jev_suggestion_impression: {
        Args: { p_triage_id: string }
        Returns: Json
      }
      pm_recover_product_comment_handle: {
        Args: { p_recovery_handle: string }
        Returns: Json
      }
      pm_repair_comment_triage_queue: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      pm_reserve_product_comment_operation: {
        Args: { p_client_operation_id: string; p_product_id: string }
        Returns: Json
      }
      pm_schedule_page: {
        Args: {
          p_after_date?: string
          p_after_id?: string
          p_business_unit: string
          p_end: string
          p_limit?: number
          p_search?: string
          p_start: string
        }
        Returns: {
          context: string
          event_date: string
          id: string
          kind: string
          status: string
          title: string
        }[]
      }
      pm_set_product_stage: {
        Args: { p_product_id: string; p_target_stage_id: string }
        Returns: {
          id: string
          lifecycle_status: string
          name: string
          stage: string
          updated_at: string
        }[]
      }
      pm_update_dependency_status: {
        Args: { p_activity_id: string; p_status: string }
        Returns: Json
      }
      pm_update_reminder_status: {
        Args: { p_notification_id: string; p_status: string }
        Returns: Json
      }
      pm_upsert_view_pref: {
        Args: { p_patch: Json; p_scope: string }
        Returns: {
          config: Json
          id: string
          profile_id: string
          scope: string
          updated_at: string
        }[]
      }
      pm_verify_jev_runtime_fence: {
        Args: {
          p_emergency_generation: number
          p_lease_token_hash: string
          p_nonce: string
          p_release_digest: string
          p_signature: string
          p_timestamp: string
          p_triage_id: string
        }
        Returns: Json
      }
      product_depth_list: {
        Args: { p_limit?: number; p_search?: string; p_selected_ids?: string[] }
        Returns: {
          code: string
          currently_selected: boolean
          id: string
          label: string
          legacy_id: number
          selectable: boolean
          status: string
        }[]
      }
      product_size_list: {
        Args: {
          p_division_code?: string
          p_limit?: number
          p_search?: string
          p_selected_ids?: string[]
        }
        Returns: {
          code: string
          company_code: string
          currently_selected: boolean
          division_code: string
          id: string
          label: string
          mg_type_code: string
          selectable: boolean
          status: string
        }[]
      }
      resolve_item_mg_category: {
        Args: { p_item_id: number }
        Returns: {
          code: string
          id: string
          name: string
        }[]
      }
      set_source_resolution:
        | {
            Args: {
              p_core_character_id?: string
              p_core_property_id?: string
              p_core_style_guide_id?: string
              p_dam_asset_id?: string
              p_entity_kind: string
              p_expected_updated_at?: string
              p_resolution_reason?: string
              p_resolution_status: string
              p_source_id: string
              p_source_system: string
            }
            Returns: Database["api"]["Views"]["source_resolution"]["Row"]
            SetofOptions: {
              from: "*"
              to: "source_resolution"
              isOneToOne: true
              isSetofReturn: false
            }
          }
        | {
            Args: {
              p_core_character_id: string
              p_core_franchise_id: string
              p_core_licensor_id: string
              p_core_property_id: string
              p_core_style_guide_id: string
              p_dam_asset_id: string
              p_entity_kind: string
              p_expected_updated_at: string
              p_resolution_reason: string
              p_resolution_status: string
              p_source_id: string
              p_source_system: string
            }
            Returns: Database["api"]["Views"]["source_resolution"]["Row"]
            SetofOptions: {
              from: "*"
              to: "source_resolution"
              isOneToOne: true
              isSetofReturn: false
            }
          }
      source_capture_inventory_exact: {
        Args: { p_table_name?: string }
        Returns: {
          carries_resolution: boolean
          count_basis: string
          count_note: string
          latest_complete_row_count: number
          latest_complete_status: string
          retained_row_count: number
          row_count: number
          source_system: string
          table_comment: string
          table_name: unknown
        }[]
      }
      taxonomy_baseline_pin_list: {
        Args: { p_baseline_key?: string; p_include_superseded?: boolean }
        Returns: unknown[]
        SetofOptions: {
          from: "*"
          to: "taxonomy_baseline_pin"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      taxonomy_sync_alert_list: {
        Args: { p_limit?: number }
        Returns: unknown[]
        SetofOptions: {
          from: "*"
          to: "taxonomy_sync_alert"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      vendor_exclusion_list: {
        Args: Record<PropertyKey, never>
        Returns: unknown[]
        SetofOptions: {
          from: "*"
          to: "vendor_exclusion"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      vendor_quarantine_list: {
        Args: Record<PropertyKey, never>
        Returns: unknown[]
        SetofOptions: {
          from: "*"
          to: "vendor_quarantine"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      vendor_sync_run_list: {
        Args: { p_limit?: number }
        Returns: unknown[]
        SetofOptions: {
          from: "*"
          to: "sync_run"
          isOneToOne: false
          isSetofReturn: true
        }
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  core: {
    Tables: {
      age_group: {
        Row: {
          created_at: string
          created_by: number
          id: number
          is_active: boolean
          name: string
          updated_at: string | null
          updated_by: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: number
          id?: number
          is_active?: boolean
          name: string
          updated_at?: string | null
          updated_by?: number | null
        }
        Update: {
          created_at?: string
          created_by?: number
          id?: number
          is_active?: boolean
          name?: string
          updated_at?: string | null
          updated_by?: number | null
        }
        Relationships: []
      }
      ai_app_feature_assignment: {
        Row: {
          app_slug: string
          display_name: string | null
          fallback_model: string | null
          feature_key: string
          primary_model: string | null
          provider_pin: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          app_slug: string
          display_name?: string | null
          fallback_model?: string | null
          feature_key: string
          primary_model?: string | null
          provider_pin?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          app_slug?: string
          display_name?: string | null
          fallback_model?: string | null
          feature_key?: string
          primary_model?: string | null
          provider_pin?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_app_feature_assignment_app_slug_feature_key_fkey"
            columns: ["app_slug", "feature_key"]
            isOneToOne: true
            referencedRelation: "ai_app_feature_registry"
            referencedColumns: ["app_slug", "feature_key"]
          },
        ]
      }
      ai_app_feature_registry: {
        Row: {
          active: boolean
          app_slug: string
          area: string
          brief: string | null
          default_model: string | null
          description: string
          feature_key: string
          label: string
          mode: string
          requires_structured_output: boolean
          requires_tools: boolean
          requires_vision: boolean
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          app_slug: string
          area: string
          brief?: string | null
          default_model?: string | null
          description: string
          feature_key: string
          label: string
          mode: string
          requires_structured_output?: boolean
          requires_tools?: boolean
          requires_vision?: boolean
        }
        Update: {
          active?: boolean
          app_slug?: string
          area?: string
          brief?: string | null
          default_model?: string | null
          description?: string
          feature_key?: string
          label?: string
          mode?: string
          requires_structured_output?: boolean
          requires_tools?: boolean
          requires_vision?: boolean
        }
        Relationships: []
      }
      ai_app_model_pool: {
        Row: {
          allowed_model_ids: string[]
          app_slug: string
          provider_endpoint: string
          updated_at: string
          updated_by: string | null
          use_all: boolean
        }
        ComputedFields: never
        Insert: {
          allowed_model_ids?: string[]
          app_slug: string
          provider_endpoint: string
          updated_at?: string
          updated_by?: string | null
          use_all?: boolean
        }
        Update: {
          allowed_model_ids?: string[]
          app_slug?: string
          provider_endpoint?: string
          updated_at?: string
          updated_by?: string | null
          use_all?: boolean
        }
        Relationships: []
      }
      ai_app_provider_key: {
        Row: {
          app_slug: string
          auth_tag_b64: string
          ciphertext_b64: string
          configured_by: string | null
          id: string
          iv_b64: string
          key_hint: string | null
          key_version: number
          provider_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          app_slug: string
          auth_tag_b64: string
          ciphertext_b64: string
          configured_by?: string | null
          id?: string
          iv_b64: string
          key_hint?: string | null
          key_version?: number
          provider_id: string
          updated_at?: string
        }
        Update: {
          app_slug?: string
          auth_tag_b64?: string
          ciphertext_b64?: string
          configured_by?: string | null
          id?: string
          iv_b64?: string
          key_hint?: string | null
          key_version?: number
          provider_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      ai_model_endpoint_route: {
        Row: {
          fallback_endpoint: string | null
          model_id: string
          provider_endpoint: string
          scope: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          fallback_endpoint?: string | null
          model_id: string
          provider_endpoint: string
          scope: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          fallback_endpoint?: string | null
          model_id?: string
          provider_endpoint?: string
          scope?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      ai_provider_catalog_cache: {
        Row: {
          fetched_at: string | null
          last_error: string | null
          models_json: NonNullable<Json>
          pricing_json: NonNullable<Json>
          provider_id: string
          warning: string | null
        }
        ComputedFields: never
        Insert: {
          fetched_at?: string | null
          last_error?: string | null
          models_json?: NonNullable<Json>
          pricing_json?: NonNullable<Json>
          provider_id: string
          warning?: string | null
        }
        Update: {
          fetched_at?: string | null
          last_error?: string | null
          models_json?: NonNullable<Json>
          pricing_json?: NonNullable<Json>
          provider_id?: string
          warning?: string | null
        }
        Relationships: []
      }
      ai_provider_observation: {
        Row: {
          detail: string | null
          id: number
          model_id: string
          observed_at: string
          outcome: string
          provider_slug: string
          reporting_app: string
          task_scope: string
        }
        ComputedFields: never
        Insert: {
          detail?: string | null
          id?: never
          model_id: string
          observed_at?: string
          outcome: string
          provider_slug: string
          reporting_app: string
          task_scope?: string
        }
        Update: {
          detail?: string | null
          id?: never
          model_id?: string
          observed_at?: string
          outcome?: string
          provider_slug?: string
          reporting_app?: string
          task_scope?: string
        }
        Relationships: []
      }
      ai_provider_registry: {
        Row: {
          evidence_url: string | null
          id: number
          image_input: boolean | null
          json_object: boolean | null
          json_schema: boolean | null
          max_output: number | null
          model_id: string
          notes: string | null
          observed_at: string
          price_checked_at: string | null
          price_completion: number | null
          price_prompt: number | null
          provider_slug: string
          reporting_app: string
          request_tips: NonNullable<Json>
          status: string
          task_scope: string
          tools: boolean | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          evidence_url?: string | null
          id?: never
          image_input?: boolean | null
          json_object?: boolean | null
          json_schema?: boolean | null
          max_output?: number | null
          model_id: string
          notes?: string | null
          observed_at?: string
          price_checked_at?: string | null
          price_completion?: number | null
          price_prompt?: number | null
          provider_slug: string
          reporting_app: string
          request_tips?: NonNullable<Json>
          status: string
          task_scope?: string
          tools?: boolean | null
          updated_at?: string
        }
        Update: {
          evidence_url?: string | null
          id?: never
          image_input?: boolean | null
          json_object?: boolean | null
          json_schema?: boolean | null
          max_output?: number | null
          model_id?: string
          notes?: string | null
          observed_at?: string
          price_checked_at?: string | null
          price_completion?: number | null
          price_prompt?: number | null
          provider_slug?: string
          reporting_app?: string
          request_tips?: NonNullable<Json>
          status?: string
          task_scope?: string
          tools?: boolean | null
          updated_at?: string
        }
        Relationships: []
      }
      art_types: {
        Row: {
          code: string
          created_at: string
          created_by: number
          divisioncode_id: number
          id: number
          is_active: boolean
          name: string
          updated_at: string | null
          updated_by: number | null
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          created_by: number
          divisioncode_id: number
          id?: number
          is_active?: boolean
          name: string
          updated_at?: string | null
          updated_by?: number | null
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: number
          divisioncode_id?: number
          id?: number
          is_active?: boolean
          name?: string
          updated_at?: string | null
          updated_by?: number | null
        }
        Relationships: []
      }
      artist: {
        Row: {
          created_at: string
          id: string
          metadata: NonNullable<Json>
          name: string
          normalized_name: string | null
          status: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          name: string
          normalized_name?: never
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          name?: string
          normalized_name?: never
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
        }
        Relationships: []
      }
      artist_types: {
        Row: {
          code: string
          created_at: string
          created_by: number
          id: number
          is_active: boolean
          name: string
          updated_at: string | null
          updated_by: number | null
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          created_by: number
          id?: number
          is_active?: boolean
          name: string
          updated_at?: string | null
          updated_by?: number | null
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: number
          id?: number
          is_active?: boolean
          name?: string
          updated_at?: string | null
          updated_by?: number | null
        }
        Relationships: []
      }
      channel: {
        Row: {
          code: string
          created_at: string
          description: string | null
          id: string
          name: string
          sort_order: number
          status: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          description?: string | null
          id?: string
          name: string
          sort_order?: number
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          sort_order?: number
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
        }
        Relationships: []
      }
      character: {
        Row: {
          code: string | null
          created_at: string
          id: string
          licensor_id: string | null
          metadata: NonNullable<Json>
          name: string
          status: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code?: string | null
          created_at?: string
          id?: string
          licensor_id?: string | null
          metadata?: NonNullable<Json>
          name: string
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
        }
        Update: {
          code?: string | null
          created_at?: string
          id?: string
          licensor_id?: string | null
          metadata?: NonNullable<Json>
          name?: string
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "character_licensor_id_fkey"
            columns: ["licensor_id"]
            isOneToOne: false
            referencedRelation: "licensor"
            referencedColumns: ["id"]
          },
        ]
      }
      character_alias: {
        Row: {
          alias: string
          character_id: string
          created_at: string
          created_by: string | null
          evidence_notes: string | null
          id: string
          licensor_id: string
          normalized_alias: string | null
          source_id: string | null
          source_system: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          alias: string
          character_id: string
          created_at?: string
          created_by?: string | null
          evidence_notes?: string | null
          id?: string
          licensor_id: string
          normalized_alias?: never
          source_id?: string | null
          source_system: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          alias?: string
          character_id?: string
          created_at?: string
          created_by?: string | null
          evidence_notes?: string | null
          id?: string
          licensor_id?: string
          normalized_alias?: never
          source_id?: string | null
          source_system?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "character_alias_character_id_fkey"
            columns: ["character_id"]
            isOneToOne: false
            referencedRelation: "character"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "character_alias_licensor_id_fkey"
            columns: ["licensor_id"]
            isOneToOne: false
            referencedRelation: "licensor"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "character_alias_parent_matches_character"
            columns: ["character_id", "licensor_id"]
            isOneToOne: false
            referencedRelation: "character"
            referencedColumns: ["id", "licensor_id"]
          },
        ]
      }
      company_source_ref: {
        Row: {
          company_id: string
          confidence:
            | "verified"
            | "probable"
            | "possible"
            | "unmatched"
            | "rejected"
          created_at: string
          id: string
          raw: NonNullable<Json>
          source_code: string | null
          source_id: string
          source_name: string | null
          source_system: string
          source_table: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          confidence?:
            | "verified"
            | "probable"
            | "possible"
            | "unmatched"
            | "rejected"
          created_at?: string
          id?: string
          raw?: NonNullable<Json>
          source_code?: string | null
          source_id: string
          source_name?: string | null
          source_system: string
          source_table: string
        }
        Update: {
          company_id?: string
          confidence?:
            | "verified"
            | "probable"
            | "possible"
            | "unmatched"
            | "rejected"
          created_at?: string
          id?: string
          raw?: NonNullable<Json>
          source_code?: string | null
          source_id?: string
          source_name?: string | null
          source_system?: string
          source_table?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_source_ref_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "customer"
            referencedColumns: ["id"]
          },
        ]
      }
      contact: {
        Row: {
          created_at: string
          email: string | null
          first_name: string | null
          full_name: string | null
          id: string
          last_name: string | null
          metadata: NonNullable<Json>
          phone: string | null
          status: "active" | "inactive" | "archived" | "deleted" | "potential"
          title: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email?: string | null
          first_name?: string | null
          full_name?: string | null
          id?: string
          last_name?: string | null
          metadata?: NonNullable<Json>
          phone?: string | null
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          title?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          email?: string | null
          first_name?: string | null
          full_name?: string | null
          id?: string
          last_name?: string | null
          metadata?: NonNullable<Json>
          phone?: string | null
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          title?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      contact_company: {
        Row: {
          company_id: string
          contact_id: string
          contact_type: string | null
          crm_department_id: string | null
          ended_at: string | null
          id: string
          is_primary: boolean
          metadata: NonNullable<Json>
          relationship_type: string
          scope: string | null
          started_at: string | null
          title: string | null
        }
        ComputedFields: never
        Insert: {
          company_id: string
          contact_id: string
          contact_type?: string | null
          crm_department_id?: string | null
          ended_at?: string | null
          id?: string
          is_primary?: boolean
          metadata?: NonNullable<Json>
          relationship_type?: string
          scope?: string | null
          started_at?: string | null
          title?: string | null
        }
        Update: {
          company_id?: string
          contact_id?: string
          contact_type?: string | null
          crm_department_id?: string | null
          ended_at?: string | null
          id?: string
          is_primary?: boolean
          metadata?: NonNullable<Json>
          relationship_type?: string
          scope?: string | null
          started_at?: string | null
          title?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "contact_company_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "customer"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_company_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contact"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_source_ref: {
        Row: {
          confidence:
            | "verified"
            | "probable"
            | "possible"
            | "unmatched"
            | "rejected"
          contact_id: string
          created_at: string
          id: string
          raw: NonNullable<Json>
          source_email: string | null
          source_id: string
          source_system: string
          source_table: string
        }
        ComputedFields: never
        Insert: {
          confidence?:
            | "verified"
            | "probable"
            | "possible"
            | "unmatched"
            | "rejected"
          contact_id: string
          created_at?: string
          id?: string
          raw?: NonNullable<Json>
          source_email?: string | null
          source_id: string
          source_system: string
          source_table: string
        }
        Update: {
          confidence?:
            | "verified"
            | "probable"
            | "possible"
            | "unmatched"
            | "rejected"
          contact_id?: string
          created_at?: string
          id?: string
          raw?: NonNullable<Json>
          source_email?: string | null
          source_id?: string
          source_system?: string
          source_table?: string
        }
        Relationships: [
          {
            foreignKeyName: "contact_source_ref_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contact"
            referencedColumns: ["id"]
          },
        ]
      }
      creative_designer: {
        Row: {
          created_at: string
          id: string
          metadata: NonNullable<Json>
          name: string
          normalized_name: string | null
          status: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          name: string
          normalized_name?: never
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          name?: string
          normalized_name?: never
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
        }
        Relationships: []
      }
      customer: {
        Row: {
          account_owner_profile_id: string | null
          address: NonNullable<Json>
          chain_type: string | null
          company_type: string
          created_at: string
          customer_status: string | null
          dilution: number | null
          display_name: string | null
          domain: string | null
          id: string
          is_potential: boolean
          logistic_load: number | null
          metadata: NonNullable<Json>
          name: string
          nickname: string | null
          normalized_name: string | null
          phone: string | null
          primary_salesperson_profile_id: string | null
          routing_aliases: string | null
          so_patterns: string | null
          status: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at: string
          website: string | null
        }
        ComputedFields: never
        Insert: {
          account_owner_profile_id?: string | null
          address?: NonNullable<Json>
          chain_type?: string | null
          company_type?: string
          created_at?: string
          customer_status?: string | null
          dilution?: number | null
          display_name?: string | null
          domain?: string | null
          id?: string
          is_potential?: boolean
          logistic_load?: number | null
          metadata?: NonNullable<Json>
          name: string
          nickname?: string | null
          normalized_name?: never
          phone?: string | null
          primary_salesperson_profile_id?: string | null
          routing_aliases?: string | null
          so_patterns?: string | null
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
          website?: string | null
        }
        Update: {
          account_owner_profile_id?: string | null
          address?: NonNullable<Json>
          chain_type?: string | null
          company_type?: string
          created_at?: string
          customer_status?: string | null
          dilution?: number | null
          display_name?: string | null
          domain?: string | null
          id?: string
          is_potential?: boolean
          logistic_load?: number | null
          metadata?: NonNullable<Json>
          name?: string
          nickname?: string | null
          normalized_name?: never
          phone?: string | null
          primary_salesperson_profile_id?: string | null
          routing_aliases?: string | null
          so_patterns?: string | null
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
          website?: string | null
        }
        Relationships: []
      }
      customer_alias: {
        Row: {
          alias: string
          alias_type: string
          created_at: string
          customer_id: string
          id: string
          normalized_alias: string | null
          notes: string | null
          source_system: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          alias: string
          alias_type?: string
          created_at?: string
          customer_id: string
          id?: string
          normalized_alias?: never
          notes?: string | null
          source_system?: string | null
          updated_at?: string
        }
        Update: {
          alias?: string
          alias_type?: string
          created_at?: string
          customer_id?: string
          id?: string
          normalized_alias?: never
          notes?: string | null
          source_system?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_alias_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customer"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_channel: {
        Row: {
          assigned_at: string
          assigned_by: string | null
          channel_id: string
          customer_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string
          assigned_by?: string | null
          channel_id: string
          customer_id: string
        }
        Update: {
          assigned_at?: string
          assigned_by?: string | null
          channel_id?: string
          customer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_channel_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "channel"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_channel_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customer"
            referencedColumns: ["id"]
          },
        ]
      }
      externalVendor: {
        Row: {
          active: string | null
          address1: string | null
          address2: string | null
          address3: string | null
          city: string | null
          companyCode: string | null
          countryCode: string | null
          createdTime: string | null
          createdUser: string | null
          email: string | null
          faxNo: string | null
          femaExpDate: string | null
          glCode: string | null
          id: number
          modTime: string | null
          modUser: string | null
          nbcExpDate: string | null
          payTermCode: string | null
          phoneNo: string | null
          separateCheck: string | null
          state: string | null
          udf01: string | null
          udf02: string | null
          udf03: string | null
          udf04: string | null
          udfDate01: string | null
          udfDate02: string | null
          vendorCode: string
          vendorDesc: string | null
          zipCode: string | null
        }
        ComputedFields: never
        Insert: {
          active?: string | null
          address1?: string | null
          address2?: string | null
          address3?: string | null
          city?: string | null
          companyCode?: string | null
          countryCode?: string | null
          createdTime?: string | null
          createdUser?: string | null
          email?: string | null
          faxNo?: string | null
          femaExpDate?: string | null
          glCode?: string | null
          id?: never
          modTime?: string | null
          modUser?: string | null
          nbcExpDate?: string | null
          payTermCode?: string | null
          phoneNo?: string | null
          separateCheck?: string | null
          state?: string | null
          udf01?: string | null
          udf02?: string | null
          udf03?: string | null
          udf04?: string | null
          udfDate01?: string | null
          udfDate02?: string | null
          vendorCode: string
          vendorDesc?: string | null
          zipCode?: string | null
        }
        Update: {
          active?: string | null
          address1?: string | null
          address2?: string | null
          address3?: string | null
          city?: string | null
          companyCode?: string | null
          countryCode?: string | null
          createdTime?: string | null
          createdUser?: string | null
          email?: string | null
          faxNo?: string | null
          femaExpDate?: string | null
          glCode?: string | null
          id?: never
          modTime?: string | null
          modUser?: string | null
          nbcExpDate?: string | null
          payTermCode?: string | null
          phoneNo?: string | null
          separateCheck?: string | null
          state?: string | null
          udf01?: string | null
          udf02?: string | null
          udf03?: string | null
          udf04?: string | null
          udfDate01?: string | null
          udfDate02?: string | null
          vendorCode?: string
          vendorDesc?: string | null
          zipCode?: string | null
        }
        Relationships: []
      }
      factory: {
        Row: {
          code: string | null
          company_id: string | null
          country: string | null
          created_at: string
          designflow_vendor_id: number | null
          display_name: string | null
          id: string
          metadata: NonNullable<Json>
          name: string
          orders_completed: number | null
          orders_with_problem: number | null
          party_type: string | null
          status: "active" | "inactive" | "archived" | "deleted" | "potential"
          trade_name: string | null
          updated_at: string
          vendor_group: string | null
        }
        ComputedFields: never
        Insert: {
          code?: string | null
          company_id?: string | null
          country?: string | null
          created_at?: string
          designflow_vendor_id?: number | null
          display_name?: string | null
          id?: string
          metadata?: NonNullable<Json>
          name: string
          orders_completed?: number | null
          orders_with_problem?: number | null
          party_type?: string | null
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          trade_name?: string | null
          updated_at?: string
          vendor_group?: string | null
        }
        Update: {
          code?: string | null
          company_id?: string | null
          country?: string | null
          created_at?: string
          designflow_vendor_id?: number | null
          display_name?: string | null
          id?: string
          metadata?: NonNullable<Json>
          name?: string
          orders_completed?: number | null
          orders_with_problem?: number | null
          party_type?: string | null
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          trade_name?: string | null
          updated_at?: string
          vendor_group?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "factory_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "customer"
            referencedColumns: ["id"]
          },
        ]
      }
      factory_alias: {
        Row: {
          alias: string
          alias_type: string
          created_at: string
          factory_id: string
          id: string
          normalized_alias: string | null
          notes: string | null
          source_system: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          alias: string
          alias_type?: string
          created_at?: string
          factory_id: string
          id?: string
          normalized_alias?: never
          notes?: string | null
          source_system?: string | null
          updated_at?: string
        }
        Update: {
          alias?: string
          alias_type?: string
          created_at?: string
          factory_id?: string
          id?: string
          normalized_alias?: never
          notes?: string | null
          source_system?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "factory_alias_factory_id_fkey"
            columns: ["factory_id"]
            isOneToOne: false
            referencedRelation: "factory"
            referencedColumns: ["id"]
          },
        ]
      }
      factory_approval: {
        Row: {
          approved_name: string | null
          created_at: string
          current_form_id: string | null
          expires_on: string | null
          facility_number: string | null
          factory_id: string
          form_reference: string | null
          id: string
          is_approved: boolean
          issued_on: string | null
          program: string
          updated_at: string
          updated_by: string | null
          value_source: string
        }
        ComputedFields: never
        Insert: {
          approved_name?: string | null
          created_at?: string
          current_form_id?: string | null
          expires_on?: string | null
          facility_number?: string | null
          factory_id: string
          form_reference?: string | null
          id?: string
          is_approved?: boolean
          issued_on?: string | null
          program: string
          updated_at?: string
          updated_by?: string | null
          value_source?: string
        }
        Update: {
          approved_name?: string | null
          created_at?: string
          current_form_id?: string | null
          expires_on?: string | null
          facility_number?: string | null
          factory_id?: string
          form_reference?: string | null
          id?: string
          is_approved?: boolean
          issued_on?: string | null
          program?: string
          updated_at?: string
          updated_by?: string | null
          value_source?: string
        }
        Relationships: [
          {
            foreignKeyName: "factory_approval_current_form_fk"
            columns: ["current_form_id"]
            isOneToOne: false
            referencedRelation: "factory_approval_form"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "factory_approval_factory_id_fkey"
            columns: ["factory_id"]
            isOneToOne: false
            referencedRelation: "factory"
            referencedColumns: ["id"]
          },
        ]
      }
      factory_approval_form: {
        Row: {
          extracted_aliases: string[] | null
          extracted_expires_on: string | null
          extracted_form_reference: string | null
          extracted_issued_on: string | null
          extracted_name: string | null
          extracted_number: string | null
          factory_id: string
          file_name: string | null
          id: string
          ocr_attempts: number
          ocr_claimed_at: string | null
          ocr_engine: string | null
          ocr_error: string | null
          ocr_processed_at: string | null
          ocr_status: string
          ocr_text: string | null
          program: string
          storage_bucket: string
          storage_path: string
          uploaded_at: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          extracted_aliases?: string[] | null
          extracted_expires_on?: string | null
          extracted_form_reference?: string | null
          extracted_issued_on?: string | null
          extracted_name?: string | null
          extracted_number?: string | null
          factory_id: string
          file_name?: string | null
          id?: string
          ocr_attempts?: number
          ocr_claimed_at?: string | null
          ocr_engine?: string | null
          ocr_error?: string | null
          ocr_processed_at?: string | null
          ocr_status?: string
          ocr_text?: string | null
          program: string
          storage_bucket?: string
          storage_path: string
          uploaded_at?: string
          uploaded_by?: string | null
        }
        Update: {
          extracted_aliases?: string[] | null
          extracted_expires_on?: string | null
          extracted_form_reference?: string | null
          extracted_issued_on?: string | null
          extracted_name?: string | null
          extracted_number?: string | null
          factory_id?: string
          file_name?: string | null
          id?: string
          ocr_attempts?: number
          ocr_claimed_at?: string | null
          ocr_engine?: string | null
          ocr_error?: string | null
          ocr_processed_at?: string | null
          ocr_status?: string
          ocr_text?: string | null
          program?: string
          storage_bucket?: string
          storage_path?: string
          uploaded_at?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "factory_approval_form_factory_id_fkey"
            columns: ["factory_id"]
            isOneToOne: false
            referencedRelation: "factory"
            referencedColumns: ["id"]
          },
        ]
      }
      factory_approval_reminder: {
        Row: {
          expires_on: string
          facility_key: string
          factory_id: string
          program: string
          sent_at: string
        }
        ComputedFields: never
        Insert: {
          expires_on: string
          facility_key?: string
          factory_id: string
          program: string
          sent_at?: string
        }
        Update: {
          expires_on?: string
          facility_key?: string
          factory_id?: string
          program?: string
          sent_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "factory_approval_reminder_factory_id_fkey"
            columns: ["factory_id"]
            isOneToOne: false
            referencedRelation: "factory"
            referencedColumns: ["id"]
          },
        ]
      }
      factory_approval_site: {
        Row: {
          approved_name: string | null
          created_at: string
          current_form_id: string | null
          expires_on: string | null
          facility_number: string
          factory_id: string
          form_reference: string | null
          id: string
          is_approved: boolean
          issued_on: string | null
          program: string
          updated_at: string
          updated_by: string | null
          value_source: string
        }
        ComputedFields: never
        Insert: {
          approved_name?: string | null
          created_at?: string
          current_form_id?: string | null
          expires_on?: string | null
          facility_number: string
          factory_id: string
          form_reference?: string | null
          id?: string
          is_approved?: boolean
          issued_on?: string | null
          program: string
          updated_at?: string
          updated_by?: string | null
          value_source?: string
        }
        Update: {
          approved_name?: string | null
          created_at?: string
          current_form_id?: string | null
          expires_on?: string | null
          facility_number?: string
          factory_id?: string
          form_reference?: string | null
          id?: string
          is_approved?: boolean
          issued_on?: string | null
          program?: string
          updated_at?: string
          updated_by?: string | null
          value_source?: string
        }
        Relationships: [
          {
            foreignKeyName: "factory_approval_site_current_form_id_fkey"
            columns: ["current_form_id"]
            isOneToOne: false
            referencedRelation: "factory_approval_form"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "factory_approval_site_factory_id_fkey"
            columns: ["factory_id"]
            isOneToOne: false
            referencedRelation: "factory"
            referencedColumns: ["id"]
          },
        ]
      }
      factory_product_category: {
        Row: {
          created_at: string
          factory_id: string
          product_category_id: string
          rank: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          factory_id: string
          product_category_id: string
          rank: number
        }
        Update: {
          created_at?: string
          factory_id?: string
          product_category_id?: string
          rank?: number
        }
        Relationships: [
          {
            foreignKeyName: "factory_product_category_factory_id_fkey"
            columns: ["factory_id"]
            isOneToOne: false
            referencedRelation: "factory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "factory_product_category_product_category_id_fkey"
            columns: ["product_category_id"]
            isOneToOne: false
            referencedRelation: "product_category"
            referencedColumns: ["id"]
          },
        ]
      }
      factory_rep: {
        Row: {
          created_at: string
          factory_id: string
          id: string
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          factory_id: string
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          factory_id?: string
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "factory_rep_factory_id_fkey"
            columns: ["factory_id"]
            isOneToOne: false
            referencedRelation: "factory"
            referencedColumns: ["id"]
          },
        ]
      }
      factory_representation: {
        Row: {
          created_at: string
          factory_id: string
          trading_company_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          factory_id: string
          trading_company_id: string
        }
        Update: {
          created_at?: string
          factory_id?: string
          trading_company_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "factory_representation_factory_id_fkey"
            columns: ["factory_id"]
            isOneToOne: false
            referencedRelation: "factory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "factory_representation_trading_company_id_fkey"
            columns: ["trading_company_id"]
            isOneToOne: false
            referencedRelation: "factory"
            referencedColumns: ["id"]
          },
        ]
      }
      factory_source_ref: {
        Row: {
          confidence:
            | "verified"
            | "probable"
            | "possible"
            | "unmatched"
            | "rejected"
          created_at: string
          factory_id: string
          id: string
          raw: NonNullable<Json>
          source_code: string | null
          source_id: string
          source_system: string
          source_table: string
        }
        ComputedFields: never
        Insert: {
          confidence?:
            | "verified"
            | "probable"
            | "possible"
            | "unmatched"
            | "rejected"
          created_at?: string
          factory_id: string
          id?: string
          raw?: NonNullable<Json>
          source_code?: string | null
          source_id: string
          source_system: string
          source_table: string
        }
        Update: {
          confidence?:
            | "verified"
            | "probable"
            | "possible"
            | "unmatched"
            | "rejected"
          created_at?: string
          factory_id?: string
          id?: string
          raw?: NonNullable<Json>
          source_code?: string | null
          source_id?: string
          source_system?: string
          source_table?: string
        }
        Relationships: [
          {
            foreignKeyName: "factory_source_ref_factory_id_fkey"
            columns: ["factory_id"]
            isOneToOne: false
            referencedRelation: "factory"
            referencedColumns: ["id"]
          },
        ]
      }
      factory_vendor_login: {
        Row: {
          created_at: string
          designflow_login_id: number
          email: string | null
          factory_id: string
          person: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          designflow_login_id: number
          email?: string | null
          factory_id: string
          person?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          designflow_login_id?: number
          email?: string | null
          factory_id?: string
          person?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "factory_vendor_login_factory_id_fkey"
            columns: ["factory_id"]
            isOneToOne: false
            referencedRelation: "factory"
            referencedColumns: ["id"]
          },
        ]
      }
      franchise: {
        Row: {
          code: string | null
          created_at: string
          created_by: string | null
          id: string
          licensor_id: string
          metadata: NonNullable<Json>
          name: string
          source_evidence: string | null
          source_id: string | null
          source_system: string
          status: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          code?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          licensor_id: string
          metadata?: NonNullable<Json>
          name: string
          source_evidence?: string | null
          source_id?: string | null
          source_system: string
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          code?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          licensor_id?: string
          metadata?: NonNullable<Json>
          name?: string
          source_evidence?: string | null
          source_id?: string | null
          source_system?: string
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "franchise_licensor_id_fkey"
            columns: ["licensor_id"]
            isOneToOne: false
            referencedRelation: "licensor"
            referencedColumns: ["id"]
          },
        ]
      }
      franchise_alias: {
        Row: {
          alias: string
          created_at: string
          created_by: string | null
          evidence_notes: string | null
          franchise_id: string
          id: string
          licensor_id: string
          normalized_alias: string | null
          source_system: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          alias: string
          created_at?: string
          created_by?: string | null
          evidence_notes?: string | null
          franchise_id: string
          id?: string
          licensor_id: string
          normalized_alias?: never
          source_system?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          alias?: string
          created_at?: string
          created_by?: string | null
          evidence_notes?: string | null
          franchise_id?: string
          id?: string
          licensor_id?: string
          normalized_alias?: never
          source_system?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "franchise_alias_franchise_fkey"
            columns: ["franchise_id", "licensor_id"]
            isOneToOne: false
            referencedRelation: "franchise"
            referencedColumns: ["id", "licensor_id"]
          },
        ]
      }
      freelance_designer: {
        Row: {
          created_at: string
          id: string
          metadata: NonNullable<Json>
          name: string
          normalized_name: string | null
          status: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          name: string
          normalized_name?: never
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          name?: string
          normalized_name?: never
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
        }
        Relationships: []
      }
      licensor: {
        Row: {
          code: string | null
          created_at: string
          id: string
          metadata: NonNullable<Json>
          name: string
          nickname: string | null
          status: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code?: string | null
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          name: string
          nickname?: string | null
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
        }
        Update: {
          code?: string | null
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          name?: string
          nickname?: string | null
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
        }
        Relationships: []
      }
      licensor_alias: {
        Row: {
          alias: string
          approval_evidence: string | null
          approval_status: string
          approved_at: string | null
          approved_by: string | null
          created_at: string
          dormancy_evidence: string | null
          evidence_notes: string | null
          id: string
          is_dormant: boolean
          licensor_id: string
          normalized_alias: string | null
          source_system: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          alias: string
          approval_evidence?: string | null
          approval_status?: string
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          dormancy_evidence?: string | null
          evidence_notes?: string | null
          id?: string
          is_dormant?: boolean
          licensor_id: string
          normalized_alias?: never
          source_system?: string | null
          updated_at?: string
        }
        Update: {
          alias?: string
          approval_evidence?: string | null
          approval_status?: string
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          dormancy_evidence?: string | null
          evidence_notes?: string | null
          id?: string
          is_dormant?: boolean
          licensor_id?: string
          normalized_alias?: never
          source_system?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "licensor_alias_licensor_id_fkey"
            columns: ["licensor_id"]
            isOneToOne: false
            referencedRelation: "licensor"
            referencedColumns: ["id"]
          },
        ]
      }
      merch_group: {
        Row: {
          code: string | null
          created_at: string
          id: string
          level: number
          metadata: NonNullable<Json>
          name: string
          parent_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code?: string | null
          created_at?: string
          id?: string
          level?: number
          metadata?: NonNullable<Json>
          name: string
          parent_id?: string | null
          updated_at?: string
        }
        Update: {
          code?: string | null
          created_at?: string
          id?: string
          level?: number
          metadata?: NonNullable<Json>
          name?: string
          parent_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "merch_group_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "merch_group"
            referencedColumns: ["id"]
          },
        ]
      }
      merch_group_review_hold: {
        Row: {
          candidate_merch_group_id: string | null
          created_at: string
          dflow_mg_id: number
          reason: string
          shared_with_count: number
        }
        ComputedFields: never
        Insert: {
          candidate_merch_group_id?: string | null
          created_at?: string
          dflow_mg_id: number
          reason: string
          shared_with_count?: number
        }
        Update: {
          candidate_merch_group_id?: string | null
          created_at?: string
          dflow_mg_id?: number
          reason?: string
          shared_with_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "merch_group_review_hold_candidate_merch_group_id_fkey"
            columns: ["candidate_merch_group_id"]
            isOneToOne: false
            referencedRelation: "merch_group"
            referencedColumns: ["id"]
          },
        ]
      }
      merchGroupMaster: {
        Row: {
          companyCode_fk: string | null
          companyCode_id_fk: number | null
          createdTime: string | null
          createdUser: string | null
          divisionCode_fk: string | null
          divisionCode_id_fk: number | null
          is_active: boolean | null
          ItemNoCode: string | null
          mg_code: string | null
          mg_desc: string | null
          mg_id: number
          mgCategory: string | null
          mgCode2: string | null
          mgTypeCode: string | null
          modTime: string | null
          modUser: string | null
        }
        ComputedFields: never
        Insert: {
          companyCode_fk?: string | null
          companyCode_id_fk?: number | null
          createdTime?: string | null
          createdUser?: string | null
          divisionCode_fk?: string | null
          divisionCode_id_fk?: number | null
          is_active?: boolean | null
          ItemNoCode?: string | null
          mg_code?: string | null
          mg_desc?: string | null
          mg_id?: never
          mgCategory?: string | null
          mgCode2?: string | null
          mgTypeCode?: string | null
          modTime?: string | null
          modUser?: string | null
        }
        Update: {
          companyCode_fk?: string | null
          companyCode_id_fk?: number | null
          createdTime?: string | null
          createdUser?: string | null
          divisionCode_fk?: string | null
          divisionCode_id_fk?: number | null
          is_active?: boolean | null
          ItemNoCode?: string | null
          mg_code?: string | null
          mg_desc?: string | null
          mg_id?: never
          mgCategory?: string | null
          mgCode2?: string | null
          mgTypeCode?: string | null
          modTime?: string | null
          modUser?: string | null
        }
        Relationships: []
      }
      merchGroupRelations: {
        Row: {
          child_mg_id: number
          createdTime: string | null
          createdUser: number
          divisionCode_id_fk: number
          grand_parent_mg_id: number | null
          id: number
          is_active: boolean | null
          modTime: string | null
          modUser: number | null
          parent_mg_id: number
        }
        ComputedFields: never
        Insert: {
          child_mg_id: number
          createdTime?: string | null
          createdUser: number
          divisionCode_id_fk: number
          grand_parent_mg_id?: number | null
          id?: never
          is_active?: boolean | null
          modTime?: string | null
          modUser?: number | null
          parent_mg_id: number
        }
        Update: {
          child_mg_id?: number
          createdTime?: string | null
          createdUser?: number
          divisionCode_id_fk?: number
          grand_parent_mg_id?: number | null
          id?: never
          is_active?: boolean | null
          modTime?: string | null
          modUser?: number | null
          parent_mg_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "merchGroupRelations_child_mg_id_fkey"
            columns: ["child_mg_id"]
            isOneToOne: false
            referencedRelation: "merchGroupMaster"
            referencedColumns: ["mg_id"]
          },
          {
            foreignKeyName: "merchGroupRelations_grand_parent_mg_id_fkey"
            columns: ["grand_parent_mg_id"]
            isOneToOne: false
            referencedRelation: "merchGroupMaster"
            referencedColumns: ["mg_id"]
          },
          {
            foreignKeyName: "merchGroupRelations_parent_mg_id_fkey"
            columns: ["parent_mg_id"]
            isOneToOne: false
            referencedRelation: "merchGroupMaster"
            referencedColumns: ["mg_id"]
          },
        ]
      }
      merchGroupRepairJournal: {
        Row: {
          action: string
          column_name: string | null
          from_id: number | null
          is_active: boolean | null
          item_id_pk: string | null
          journal_id: number
          mg_code: string | null
          mg_id: number | null
          parent_id: number | null
          previous_active: boolean | null
          previous_desc: string | null
          recorded_at: string
          run_id: string
          to_id: number | null
        }
        ComputedFields: never
        Insert: {
          action: string
          column_name?: string | null
          from_id?: number | null
          is_active?: boolean | null
          item_id_pk?: string | null
          journal_id?: never
          mg_code?: string | null
          mg_id?: number | null
          parent_id?: number | null
          previous_active?: boolean | null
          previous_desc?: string | null
          recorded_at?: string
          run_id: string
          to_id?: number | null
        }
        Update: {
          action?: string
          column_name?: string | null
          from_id?: number | null
          is_active?: boolean | null
          item_id_pk?: string | null
          journal_id?: never
          mg_code?: string | null
          mg_id?: number | null
          parent_id?: number | null
          previous_active?: boolean | null
          previous_desc?: string | null
          recorded_at?: string
          run_id?: string
          to_id?: number | null
        }
        Relationships: []
      }
      mg_category: {
        Row: {
          code: string
          created_at: string
          id: string
          is_active: boolean
          metadata: NonNullable<Json>
          name: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          id?: string
          is_active?: boolean
          metadata?: NonNullable<Json>
          name: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          id?: string
          is_active?: boolean
          metadata?: NonNullable<Json>
          name?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      mg_category_merch_group: {
        Row: {
          created_at: string
          id: string
          merch_group_mg_id: number
          mg_category_id: string
          source: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          merch_group_mg_id: number
          mg_category_id: string
          source?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          merch_group_mg_id?: number
          mg_category_id?: string
          source?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "mg_category_merch_group_mg_category_id_fkey"
            columns: ["mg_category_id"]
            isOneToOne: false
            referencedRelation: "mg_category"
            referencedColumns: ["id"]
          },
        ]
      }
      mgCodeRequest: {
        Row: {
          created_by: number
          created_time: string
          email_log_id: number | null
          id: number
          mg_category: string | null
          note: string | null
          status: number
          updated_by: number | null
          updated_time: string | null
        }
        ComputedFields: never
        Insert: {
          created_by: number
          created_time?: string
          email_log_id?: number | null
          id?: never
          mg_category?: string | null
          note?: string | null
          status?: number
          updated_by?: number | null
          updated_time?: string | null
        }
        Update: {
          created_by?: number
          created_time?: string
          email_log_id?: number | null
          id?: never
          mg_category?: string | null
          note?: string | null
          status?: number
          updated_by?: number | null
          updated_time?: string | null
        }
        Relationships: []
      }
      mgCodeRequestCode: {
        Row: {
          id: number
          is_new: boolean
          merch_group_id: number | null
          mg_code: string | null
          mg_type: string
          request_id: number
          requested_text: string | null
        }
        ComputedFields: never
        Insert: {
          id?: never
          is_new?: boolean
          merch_group_id?: number | null
          mg_code?: string | null
          mg_type: string
          request_id: number
          requested_text?: string | null
        }
        Update: {
          id?: never
          is_new?: boolean
          merch_group_id?: number | null
          mg_code?: string | null
          mg_type?: string
          request_id?: number
          requested_text?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mgCodeRequestCode_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "mgCodeRequest"
            referencedColumns: ["id"]
          },
        ]
      }
      mgCodeRequestComment: {
        Row: {
          action: string
          body: string
          created_by: number
          created_time: string
          email_log_id: number | null
          id: number
          parent_comment_id: number | null
          request_id: number
        }
        ComputedFields: never
        Insert: {
          action: string
          body: string
          created_by: number
          created_time?: string
          email_log_id?: number | null
          id?: never
          parent_comment_id?: number | null
          request_id: number
        }
        Update: {
          action?: string
          body?: string
          created_by?: number
          created_time?: string
          email_log_id?: number | null
          id?: never
          parent_comment_id?: number | null
          request_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "mgCodeRequestComment_parent_comment_id_fkey"
            columns: ["request_id", "parent_comment_id"]
            isOneToOne: false
            referencedRelation: "mgCodeRequestComment"
            referencedColumns: ["request_id", "id"]
          },
          {
            foreignKeyName: "mgCodeRequestComment_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "mgCodeRequest"
            referencedColumns: ["id"]
          },
        ]
      }
      mgCodeRequestDivision: {
        Row: {
          division_id: number
          id: number
          request_id: number
        }
        ComputedFields: never
        Insert: {
          division_id: number
          id?: never
          request_id: number
        }
        Update: {
          division_id?: number
          id?: never
          request_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "mgCodeRequestDivision_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "mgCodeRequest"
            referencedColumns: ["id"]
          },
        ]
      }
      packaging_type: {
        Row: {
          code: string | null
          created_at: string
          id: string
          metadata: NonNullable<Json>
          name: string
          normalized_name: string | null
          status: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code?: string | null
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          name: string
          normalized_name?: never
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
        }
        Update: {
          code?: string | null
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          name?: string
          normalized_name?: never
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
        }
        Relationships: []
      }
      product_category: {
        Row: {
          created_at: string
          id: string
          metadata: NonNullable<Json>
          name: string
          parent_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          name: string
          parent_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          name?: string
          parent_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_category_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "product_category"
            referencedColumns: ["id"]
          },
        ]
      }
      product_depth: {
        Row: {
          code: string
          created_at: string
          id: string
          label: string
          legacy_audit_text: string | null
          legacy_id: number | null
          legacy_status: string | null
          metadata: NonNullable<Json>
          sort_order: number | null
          source_system: string
          status: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          id?: string
          label: string
          legacy_audit_text?: string | null
          legacy_id?: number | null
          legacy_status?: string | null
          metadata?: NonNullable<Json>
          sort_order?: number | null
          source_system?: string
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          id?: string
          label?: string
          legacy_audit_text?: string | null
          legacy_id?: number | null
          legacy_status?: string | null
          metadata?: NonNullable<Json>
          sort_order?: number | null
          source_system?: string
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
        }
        Relationships: []
      }
      product_depth_source_ref: {
        Row: {
          captured_at: string
          id: string
          metadata: NonNullable<Json>
          product_depth_id: string
          source_code: string | null
          source_id: string
          source_label: string | null
          source_system: string
          source_table: string
        }
        ComputedFields: never
        Insert: {
          captured_at?: string
          id?: string
          metadata?: NonNullable<Json>
          product_depth_id: string
          source_code?: string | null
          source_id: string
          source_label?: string | null
          source_system: string
          source_table: string
        }
        Update: {
          captured_at?: string
          id?: string
          metadata?: NonNullable<Json>
          product_depth_id?: string
          source_code?: string | null
          source_id?: string
          source_label?: string | null
          source_system?: string
          source_table?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_depth_source_ref_product_depth_id_fkey"
            columns: ["product_depth_id"]
            isOneToOne: false
            referencedRelation: "product_depth"
            referencedColumns: ["id"]
          },
        ]
      }
      product_material: {
        Row: {
          code: string | null
          created_at: string
          id: string
          material: string | null
          metadata: NonNullable<Json>
          name: string
          product_subtype_id: string | null
          product_type_id: string | null
          status: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code?: string | null
          created_at?: string
          id?: string
          material?: string | null
          metadata?: NonNullable<Json>
          name: string
          product_subtype_id?: string | null
          product_type_id?: string | null
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
        }
        Update: {
          code?: string | null
          created_at?: string
          id?: string
          material?: string | null
          metadata?: NonNullable<Json>
          name?: string
          product_subtype_id?: string | null
          product_type_id?: string | null
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_material_product_subtype_id_fkey"
            columns: ["product_subtype_id"]
            isOneToOne: false
            referencedRelation: "product_subtype"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_material_product_type_id_fkey"
            columns: ["product_type_id"]
            isOneToOne: false
            referencedRelation: "product_type"
            referencedColumns: ["id"]
          },
        ]
      }
      product_size: {
        Row: {
          code: string
          company_code: string
          created_at: string
          division_code: string
          first_seen_at: string
          id: string
          label: string
          label_source: string
          last_seen_in_source_at: string | null
          legacy_label: string | null
          metadata: NonNullable<Json>
          mg_type_code: string
          retired_at: string | null
          status: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          company_code: string
          created_at?: string
          division_code: string
          first_seen_at?: string
          id?: string
          label: string
          label_source?: string
          last_seen_in_source_at?: string | null
          legacy_label?: string | null
          metadata?: NonNullable<Json>
          mg_type_code?: string
          retired_at?: string | null
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
        }
        Update: {
          code?: string
          company_code?: string
          created_at?: string
          division_code?: string
          first_seen_at?: string
          id?: string
          label?: string
          label_source?: string
          last_seen_in_source_at?: string | null
          legacy_label?: string | null
          metadata?: NonNullable<Json>
          mg_type_code?: string
          retired_at?: string | null
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
        }
        Relationships: []
      }
      product_size_source_ref: {
        Row: {
          captured_at: string
          id: string
          metadata: NonNullable<Json>
          product_size_id: string
          source_code: string | null
          source_id: string
          source_is_active: boolean | null
          source_label: string | null
          source_system: string
          source_table: string
        }
        ComputedFields: never
        Insert: {
          captured_at?: string
          id?: string
          metadata?: NonNullable<Json>
          product_size_id: string
          source_code?: string | null
          source_id: string
          source_is_active?: boolean | null
          source_label?: string | null
          source_system: string
          source_table: string
        }
        Update: {
          captured_at?: string
          id?: string
          metadata?: NonNullable<Json>
          product_size_id?: string
          source_code?: string | null
          source_id?: string
          source_is_active?: boolean | null
          source_label?: string | null
          source_system?: string
          source_table?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_size_source_ref_product_size_id_fkey"
            columns: ["product_size_id"]
            isOneToOne: false
            referencedRelation: "product_size"
            referencedColumns: ["id"]
          },
        ]
      }
      product_subtype: {
        Row: {
          code: string | null
          created_at: string
          id: string
          metadata: NonNullable<Json>
          name: string
          product_type_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code?: string | null
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          name: string
          product_type_id?: string | null
          updated_at?: string
        }
        Update: {
          code?: string | null
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          name?: string
          product_type_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_subtype_product_type_id_fkey"
            columns: ["product_type_id"]
            isOneToOne: false
            referencedRelation: "product_type"
            referencedColumns: ["id"]
          },
        ]
      }
      product_type: {
        Row: {
          category_id: string | null
          code: string | null
          created_at: string
          id: string
          metadata: NonNullable<Json>
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category_id?: string | null
          code?: string | null
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          name: string
          updated_at?: string
        }
        Update: {
          category_id?: string | null
          code?: string | null
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_type_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "product_category"
            referencedColumns: ["id"]
          },
        ]
      }
      property: {
        Row: {
          code: string | null
          created_at: string
          id: string
          licensor_id: string
          metadata: NonNullable<Json>
          name: string
          nickname: string | null
          short_name: string | null
          status: "active" | "inactive" | "archived" | "deleted" | "potential"
          submission_property_id: string | null
          submission_property_name: string | null
          submission_source: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code?: string | null
          created_at?: string
          id?: string
          licensor_id: string
          metadata?: NonNullable<Json>
          name: string
          nickname?: string | null
          short_name?: string | null
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          submission_property_id?: string | null
          submission_property_name?: string | null
          submission_source?: string | null
          updated_at?: string
        }
        Update: {
          code?: string | null
          created_at?: string
          id?: string
          licensor_id?: string
          metadata?: NonNullable<Json>
          name?: string
          nickname?: string | null
          short_name?: string | null
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          submission_property_id?: string | null
          submission_property_name?: string | null
          submission_source?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_licensor_id_fkey"
            columns: ["licensor_id"]
            isOneToOne: false
            referencedRelation: "licensor"
            referencedColumns: ["id"]
          },
        ]
      }
      property_alias: {
        Row: {
          alias: string
          approved_at: string | null
          approved_by: string | null
          created_at: string
          cross_app_certified: boolean
          evidence_notes: string | null
          id: string
          licensor_id: string
          normalized_alias: string | null
          property_id: string
          source_system: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          alias: string
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          cross_app_certified?: boolean
          evidence_notes?: string | null
          id?: string
          licensor_id: string
          normalized_alias?: never
          property_id: string
          source_system?: string | null
          updated_at?: string
        }
        Update: {
          alias?: string
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          cross_app_certified?: boolean
          evidence_notes?: string | null
          id?: string
          licensor_id?: string
          normalized_alias?: never
          property_id?: string
          source_system?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_alias_licensor_id_fkey"
            columns: ["licensor_id"]
            isOneToOne: false
            referencedRelation: "licensor"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_alias_parent_matches_property"
            columns: ["property_id", "licensor_id"]
            isOneToOne: false
            referencedRelation: "property"
            referencedColumns: ["id", "licensor_id"]
          },
          {
            foreignKeyName: "property_alias_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "property"
            referencedColumns: ["id"]
          },
        ]
      }
      property_character_associations: {
        Row: {
          character_id: string
          created_at: string
          is_current: boolean
          property_id: string
          retired_at: string | null
          retired_reason: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          character_id: string
          created_at?: string
          is_current?: boolean
          property_id: string
          retired_at?: string | null
          retired_reason?: string | null
          updated_at?: string
        }
        Update: {
          character_id?: string
          created_at?: string
          is_current?: boolean
          property_id?: string
          retired_at?: string | null
          retired_reason?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_character_associations_character_id_fkey"
            columns: ["character_id"]
            isOneToOne: false
            referencedRelation: "character"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_character_associations_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "property"
            referencedColumns: ["id"]
          },
        ]
      }
      property_character_source_edge: {
        Row: {
          character_id: string
          confidence: number | null
          created_at: string
          created_by: string | null
          evidence_kind: Database["core"]["Enums"]["relationship_evidence_kind"]
          id: string
          is_current: boolean
          is_direct_source_relationship: boolean | null
          licensor_id: string
          metadata: NonNullable<Json>
          observation_count: number
          property_id: string
          source_evidence: string | null
          source_id: string | null
          source_system: string
          superseded_at: string | null
          superseded_reason: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          character_id: string
          confidence?: number | null
          created_at?: string
          created_by?: string | null
          evidence_kind: Database["core"]["Enums"]["relationship_evidence_kind"]
          id?: string
          is_current?: boolean
          is_direct_source_relationship?: never
          licensor_id: string
          metadata?: NonNullable<Json>
          observation_count?: number
          property_id: string
          source_evidence?: string | null
          source_id?: string | null
          source_system: string
          superseded_at?: string | null
          superseded_reason?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          character_id?: string
          confidence?: number | null
          created_at?: string
          created_by?: string | null
          evidence_kind?: Database["core"]["Enums"]["relationship_evidence_kind"]
          id?: string
          is_current?: boolean
          is_direct_source_relationship?: never
          licensor_id?: string
          metadata?: NonNullable<Json>
          observation_count?: number
          property_id?: string
          source_evidence?: string | null
          source_id?: string | null
          source_system?: string
          superseded_at?: string | null
          superseded_reason?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "property_character_source_edge_character_id_fkey"
            columns: ["character_id"]
            isOneToOne: false
            referencedRelation: "character"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_character_source_edge_licensor_id_fkey"
            columns: ["licensor_id"]
            isOneToOne: false
            referencedRelation: "licensor"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_character_source_edge_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "property"
            referencedColumns: ["id"]
          },
        ]
      }
      property_franchise: {
        Row: {
          created_at: string
          franchise_id: string
          is_current: boolean
          property_id: string
          retired_at: string | null
          retired_reason: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          franchise_id: string
          is_current?: boolean
          property_id: string
          retired_at?: string | null
          retired_reason?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          franchise_id?: string
          is_current?: boolean
          property_id?: string
          retired_at?: string | null
          retired_reason?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_franchise_franchise_id_fkey"
            columns: ["franchise_id"]
            isOneToOne: false
            referencedRelation: "franchise"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_franchise_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "property"
            referencedColumns: ["id"]
          },
        ]
      }
      property_franchise_source_edge: {
        Row: {
          confidence: number | null
          created_at: string
          created_by: string | null
          evidence_kind: Database["core"]["Enums"]["relationship_evidence_kind"]
          franchise_id: string
          id: string
          is_current: boolean
          is_direct_source_relationship: boolean | null
          licensor_id: string
          metadata: NonNullable<Json>
          observation_count: number
          property_id: string
          source_evidence: string | null
          source_id: string | null
          source_system: string
          superseded_at: string | null
          superseded_reason: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          confidence?: number | null
          created_at?: string
          created_by?: string | null
          evidence_kind: Database["core"]["Enums"]["relationship_evidence_kind"]
          franchise_id: string
          id?: string
          is_current?: boolean
          is_direct_source_relationship?: never
          licensor_id: string
          metadata?: NonNullable<Json>
          observation_count?: number
          property_id: string
          source_evidence?: string | null
          source_id?: string | null
          source_system: string
          superseded_at?: string | null
          superseded_reason?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          confidence?: number | null
          created_at?: string
          created_by?: string | null
          evidence_kind?: Database["core"]["Enums"]["relationship_evidence_kind"]
          franchise_id?: string
          id?: string
          is_current?: boolean
          is_direct_source_relationship?: never
          licensor_id?: string
          metadata?: NonNullable<Json>
          observation_count?: number
          property_id?: string
          source_evidence?: string | null
          source_id?: string | null
          source_system?: string
          superseded_at?: string | null
          superseded_reason?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "property_franchise_source_edge_franchise_id_fkey"
            columns: ["franchise_id"]
            isOneToOne: false
            referencedRelation: "franchise"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_franchise_source_edge_licensor_id_fkey"
            columns: ["licensor_id"]
            isOneToOne: false
            referencedRelation: "licensor"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_franchise_source_edge_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "property"
            referencedColumns: ["id"]
          },
        ]
      }
      property_site_path: {
        Row: {
          created_at: string
          id: string
          is_current: boolean
          licensor_site: string
          ordinal: number
          property_id: string
          site_character_id: string | null
          site_character_name: string | null
          site_property_id: string | null
          site_property_name: string
          source_evidence: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_current?: boolean
          licensor_site: string
          ordinal?: number
          property_id: string
          site_character_id?: string | null
          site_character_name?: string | null
          site_property_id?: string | null
          site_property_name: string
          source_evidence: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_current?: boolean
          licensor_site?: string
          ordinal?: number
          property_id?: string
          site_character_id?: string | null
          site_character_name?: string | null
          site_property_id?: string | null
          site_property_name?: string
          source_evidence?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_site_path_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "property"
            referencedColumns: ["id"]
          },
        ]
      }
      property_style_guide: {
        Row: {
          created_at: string
          is_current: boolean
          property_id: string
          retired_at: string | null
          retired_reason: string | null
          style_guide_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          is_current?: boolean
          property_id: string
          retired_at?: string | null
          retired_reason?: string | null
          style_guide_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          is_current?: boolean
          property_id?: string
          retired_at?: string | null
          retired_reason?: string | null
          style_guide_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_style_guide_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "property"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_style_guide_style_guide_id_fkey"
            columns: ["style_guide_id"]
            isOneToOne: false
            referencedRelation: "style_guide"
            referencedColumns: ["id"]
          },
        ]
      }
      property_style_guide_source_edge: {
        Row: {
          confidence: number | null
          created_at: string
          created_by: string | null
          evidence_kind: Database["core"]["Enums"]["relationship_evidence_kind"]
          id: string
          is_current: boolean
          is_direct_source_relationship: boolean | null
          licensor_id: string
          metadata: NonNullable<Json>
          observation_count: number
          property_id: string
          source_evidence: string | null
          source_id: string | null
          source_system: string
          style_guide_id: string
          superseded_at: string | null
          superseded_reason: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          confidence?: number | null
          created_at?: string
          created_by?: string | null
          evidence_kind: Database["core"]["Enums"]["relationship_evidence_kind"]
          id?: string
          is_current?: boolean
          is_direct_source_relationship?: never
          licensor_id: string
          metadata?: NonNullable<Json>
          observation_count?: number
          property_id: string
          source_evidence?: string | null
          source_id?: string | null
          source_system: string
          style_guide_id: string
          superseded_at?: string | null
          superseded_reason?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          confidence?: number | null
          created_at?: string
          created_by?: string | null
          evidence_kind?: Database["core"]["Enums"]["relationship_evidence_kind"]
          id?: string
          is_current?: boolean
          is_direct_source_relationship?: never
          licensor_id?: string
          metadata?: NonNullable<Json>
          observation_count?: number
          property_id?: string
          source_evidence?: string | null
          source_id?: string | null
          source_system?: string
          style_guide_id?: string
          superseded_at?: string | null
          superseded_reason?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "property_style_guide_source_edge_licensor_id_fkey"
            columns: ["licensor_id"]
            isOneToOne: false
            referencedRelation: "licensor"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_style_guide_source_edge_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "property"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_style_guide_source_edge_style_guide_id_fkey"
            columns: ["style_guide_id"]
            isOneToOne: false
            referencedRelation: "style_guide"
            referencedColumns: ["id"]
          },
        ]
      }
      sku_ref: {
        Row: {
          confidence:
            | "verified"
            | "probable"
            | "possible"
            | "unmatched"
            | "rejected"
          created_at: string
          entity_id: string
          entity_schema: string
          entity_table: string
          id: string
          normalized_sku: string | null
          raw: NonNullable<Json>
          sku: string
          source_id: string | null
          source_system: string | null
          source_table: string | null
        }
        ComputedFields: never
        Insert: {
          confidence?:
            | "verified"
            | "probable"
            | "possible"
            | "unmatched"
            | "rejected"
          created_at?: string
          entity_id: string
          entity_schema: string
          entity_table: string
          id?: string
          normalized_sku?: never
          raw?: NonNullable<Json>
          sku: string
          source_id?: string | null
          source_system?: string | null
          source_table?: string | null
        }
        Update: {
          confidence?:
            | "verified"
            | "probable"
            | "possible"
            | "unmatched"
            | "rejected"
          created_at?: string
          entity_id?: string
          entity_schema?: string
          entity_table?: string
          id?: string
          normalized_sku?: never
          raw?: NonNullable<Json>
          sku?: string
          source_id?: string | null
          source_system?: string | null
          source_table?: string | null
        }
        Relationships: []
      }
      style_guide: {
        Row: {
          code: string | null
          created_at: string
          id: string
          licensor_id: string | null
          metadata: NonNullable<Json>
          name: string
          parent_style_guide_id: string | null
          property_id: string | null
          status: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code?: string | null
          created_at?: string
          id?: string
          licensor_id?: string | null
          metadata?: NonNullable<Json>
          name: string
          parent_style_guide_id?: string | null
          property_id?: string | null
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
        }
        Update: {
          code?: string | null
          created_at?: string
          id?: string
          licensor_id?: string | null
          metadata?: NonNullable<Json>
          name?: string
          parent_style_guide_id?: string | null
          property_id?: string | null
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "style_guide_licensor_id_fkey"
            columns: ["licensor_id"]
            isOneToOne: false
            referencedRelation: "licensor"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "style_guide_parent_style_guide_id_fkey"
            columns: ["parent_style_guide_id"]
            isOneToOne: false
            referencedRelation: "style_guide"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "style_guide_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "property"
            referencedColumns: ["id"]
          },
        ]
      }
      style_guide_character: {
        Row: {
          character_id: string
          created_at: string
          is_current: boolean
          metadata: NonNullable<Json>
          retired_at: string | null
          retired_reason: string | null
          style_guide_id: string
        }
        ComputedFields: never
        Insert: {
          character_id: string
          created_at?: string
          is_current?: boolean
          metadata?: NonNullable<Json>
          retired_at?: string | null
          retired_reason?: string | null
          style_guide_id: string
        }
        Update: {
          character_id?: string
          created_at?: string
          is_current?: boolean
          metadata?: NonNullable<Json>
          retired_at?: string | null
          retired_reason?: string | null
          style_guide_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "style_guide_character_style_guide_id_fkey"
            columns: ["style_guide_id"]
            isOneToOne: false
            referencedRelation: "style_guide"
            referencedColumns: ["id"]
          },
        ]
      }
      style_guide_character_source_edge: {
        Row: {
          character_id: string
          confidence: number | null
          created_at: string
          created_by: string | null
          evidence_kind: Database["core"]["Enums"]["relationship_evidence_kind"]
          id: string
          is_current: boolean
          is_direct_source_relationship: boolean | null
          licensor_id: string
          metadata: NonNullable<Json>
          observation_count: number
          source_evidence: string | null
          source_id: string | null
          source_system: string
          style_guide_id: string
          superseded_at: string | null
          superseded_reason: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          character_id: string
          confidence?: number | null
          created_at?: string
          created_by?: string | null
          evidence_kind: Database["core"]["Enums"]["relationship_evidence_kind"]
          id?: string
          is_current?: boolean
          is_direct_source_relationship?: never
          licensor_id: string
          metadata?: NonNullable<Json>
          observation_count?: number
          source_evidence?: string | null
          source_id?: string | null
          source_system: string
          style_guide_id: string
          superseded_at?: string | null
          superseded_reason?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          character_id?: string
          confidence?: number | null
          created_at?: string
          created_by?: string | null
          evidence_kind?: Database["core"]["Enums"]["relationship_evidence_kind"]
          id?: string
          is_current?: boolean
          is_direct_source_relationship?: never
          licensor_id?: string
          metadata?: NonNullable<Json>
          observation_count?: number
          source_evidence?: string | null
          source_id?: string | null
          source_system?: string
          style_guide_id?: string
          superseded_at?: string | null
          superseded_reason?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "style_guide_character_source_edge_character_id_fkey"
            columns: ["character_id"]
            isOneToOne: false
            referencedRelation: "character"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "style_guide_character_source_edge_licensor_id_fkey"
            columns: ["licensor_id"]
            isOneToOne: false
            referencedRelation: "licensor"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "style_guide_character_source_edge_style_guide_id_fkey"
            columns: ["style_guide_id"]
            isOneToOne: false
            referencedRelation: "style_guide"
            referencedColumns: ["id"]
          },
        ]
      }
      taxonomy_owner_ruling: {
        Row: {
          action_taken: string
          created_at: string
          entity_code: string | null
          entity_id: string | null
          entity_name: string | null
          entity_schema: string
          entity_table: string
          id: string
          open_questions: string | null
          ruled_at: string
          ruled_by: string
          ruling: string
          ruling_evidence: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          action_taken: string
          created_at?: string
          entity_code?: string | null
          entity_id?: string | null
          entity_name?: string | null
          entity_schema?: string
          entity_table: string
          id?: string
          open_questions?: string | null
          ruled_at: string
          ruled_by: string
          ruling: string
          ruling_evidence: string
          updated_at?: string
        }
        Update: {
          action_taken?: string
          created_at?: string
          entity_code?: string | null
          entity_id?: string | null
          entity_name?: string | null
          entity_schema?: string
          entity_table?: string
          id?: string
          open_questions?: string | null
          ruled_at?: string
          ruled_by?: string
          ruling?: string
          ruling_evidence?: string
          updated_at?: string
        }
        Relationships: []
      }
      taxonomy_source_ref: {
        Row: {
          confidence:
            | "verified"
            | "probable"
            | "possible"
            | "unmatched"
            | "rejected"
          created_at: string
          entity_id: string
          entity_schema: string
          entity_table: string
          first_seen_at: string | null
          id: string
          last_seen_at: string | null
          missing_since: string | null
          raw: NonNullable<Json>
          source_code: string | null
          source_id: string
          source_licensor_id: string | null
          source_name: string | null
          source_system: string
          source_table: string
        }
        ComputedFields: never
        Insert: {
          confidence?:
            | "verified"
            | "probable"
            | "possible"
            | "unmatched"
            | "rejected"
          created_at?: string
          entity_id: string
          entity_schema?: string
          entity_table: string
          first_seen_at?: string | null
          id?: string
          last_seen_at?: string | null
          missing_since?: string | null
          raw?: NonNullable<Json>
          source_code?: string | null
          source_id: string
          source_licensor_id?: string | null
          source_name?: string | null
          source_system: string
          source_table: string
        }
        Update: {
          confidence?:
            | "verified"
            | "probable"
            | "possible"
            | "unmatched"
            | "rejected"
          created_at?: string
          entity_id?: string
          entity_schema?: string
          entity_table?: string
          first_seen_at?: string | null
          id?: string
          last_seen_at?: string | null
          missing_since?: string | null
          raw?: NonNullable<Json>
          source_code?: string | null
          source_id?: string
          source_licensor_id?: string | null
          source_name?: string | null
          source_system?: string
          source_table?: string
        }
        Relationships: [
          {
            foreignKeyName: "taxonomy_source_ref_source_licensor_id_fkey"
            columns: ["source_licensor_id"]
            isOneToOne: false
            referencedRelation: "licensor"
            referencedColumns: ["id"]
          },
        ]
      }
      technical_designer: {
        Row: {
          created_at: string
          id: string
          metadata: NonNullable<Json>
          name: string
          normalized_name: string | null
          status: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          name: string
          normalized_name?: never
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          name?: string
          normalized_name?: never
          status?: "active" | "inactive" | "archived" | "deleted" | "potential"
          updated_at?: string
        }
        Relationships: []
      }
      vendor: {
        Row: {
          factory_id_fk: number | null
          vendor_access: string | null
          vendor_address1: string | null
          vendor_address2: string | null
          vendor_company_name: string | null
          vendor_company_nickname: string | null
          vendor_country: string | null
          vendor_email: string | null
          vendor_id: number
          vendor_lastname: string | null
          vendor_name: string | null
          vendor_passw: string | null
          vendor_phone1: string | null
          vendor_phone2: string | null
          vendor_profile_photo: string | null
          vendor_status: string | null
          vendor_wechatId: string | null
        }
        ComputedFields: never
        Insert: {
          factory_id_fk?: number | null
          vendor_access?: string | null
          vendor_address1?: string | null
          vendor_address2?: string | null
          vendor_company_name?: string | null
          vendor_company_nickname?: string | null
          vendor_country?: string | null
          vendor_email?: string | null
          vendor_id?: number
          vendor_lastname?: string | null
          vendor_name?: string | null
          vendor_passw?: string | null
          vendor_phone1?: string | null
          vendor_phone2?: string | null
          vendor_profile_photo?: string | null
          vendor_status?: string | null
          vendor_wechatId?: string | null
        }
        Update: {
          factory_id_fk?: number | null
          vendor_access?: string | null
          vendor_address1?: string | null
          vendor_address2?: string | null
          vendor_company_name?: string | null
          vendor_company_nickname?: string | null
          vendor_country?: string | null
          vendor_email?: string | null
          vendor_id?: number
          vendor_lastname?: string | null
          vendor_name?: string | null
          vendor_passw?: string | null
          vendor_phone1?: string | null
          vendor_phone2?: string | null
          vendor_profile_photo?: string | null
          vendor_status?: string | null
          vendor_wechatId?: string | null
        }
        Relationships: []
      }
      vendor_contact: {
        Row: {
          contact_id: string | null
          factory_id: string | null
          id: string
          is_primary: boolean
          metadata: NonNullable<Json>
          role: string | null
        }
        ComputedFields: never
        Insert: {
          contact_id?: string | null
          factory_id?: string | null
          id?: string
          is_primary?: boolean
          metadata?: NonNullable<Json>
          role?: string | null
        }
        Update: {
          contact_id?: string | null
          factory_id?: string | null
          id?: string
          is_primary?: boolean
          metadata?: NonNullable<Json>
          role?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "vendor_contact_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contact"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_contact_factory_id_fkey"
            columns: ["factory_id"]
            isOneToOne: false
            referencedRelation: "factory"
            referencedColumns: ["id"]
          },
        ]
      }
      vendorGroup: {
        Row: {
          factory_ids: number[] | null
          id: number
          name: string
        }
        ComputedFields: never
        Insert: {
          factory_ids?: number[] | null
          id?: number
          name: string
        }
        Update: {
          factory_ids?: number[] | null
          id?: number
          name?: string
        }
        Relationships: []
      }
    }
    Views: {
      ai_provider_registry_effective: {
        Row: {
          calls_7d: number | null
          evidence_url: string | null
          failure_rate_7d: number | null
          failures_7d: number | null
          id: number | null
          image_input: boolean | null
          json_object: boolean | null
          json_schema: boolean | null
          max_output: number | null
          model_id: string | null
          notes: string | null
          observed_at: string | null
          price_checked_at: string | null
          price_completion: number | null
          price_prompt: number | null
          provider_slug: string | null
          reporting_app: string | null
          request_tips: Json | null
          status: string | null
          task_scope: string | null
          tools: boolean | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      externalCustomer: {
        Row: {
          active: string | null
          address1: string | null
          address2: string | null
          address3: string | null
          aRCustomerCode: string | null
          city: string | null
          commissionPerc1: string | null
          commissionPerc2: string | null
          companyCode: string | null
          countryCode: string | null
          createdTime: string | null
          createdUser: string | null
          currencyCode: string | null
          customerCode: string | null
          customerDBA: string | null
          customerDesc: string | null
          customerTypeCode: string | null
          dsCat: string | null
          factorCode: string | null
          faxNo: string | null
          glCode: string | null
          id: number | null
          modTime: string | null
          modUser: string | null
          oldCustomerCode: string | null
          parentCustomerCode: string | null
          phoneNo: string | null
          regionCode: string | null
          salesPersonCode1: string | null
          salesPersonCode2: string | null
          state: string | null
          udf01: string | null
          udf02: string | null
          udf03: string | null
          udf04: string | null
          udfDate01: string | null
          udfDate02: string | null
          useConsolidatedInvoice: string | null
          vendorNumber: string | null
          zipCode: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      factory_approval_renewal_due: {
        Row: {
          approved_name: string | null
          days_left: number | null
          expires_on: string | null
          facility_number: string | null
          factory_id: string | null
          factory_name: string | null
          form_name: string | null
          program: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      property_character_associations_current: {
        Row: {
          character_id: string | null
          created_at: string | null
          is_current: boolean | null
          property_id: string | null
          retired_at: string | null
          retired_reason: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          character_id?: string | null
          created_at?: string | null
          is_current?: boolean | null
          property_id?: string | null
          retired_at?: string | null
          retired_reason?: string | null
          updated_at?: string | null
        }
        Update: {
          character_id?: string | null
          created_at?: string | null
          is_current?: boolean | null
          property_id?: string | null
          retired_at?: string | null
          retired_reason?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "property_character_associations_character_id_fkey"
            columns: ["character_id"]
            isOneToOne: false
            referencedRelation: "character"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_character_associations_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "property"
            referencedColumns: ["id"]
          },
        ]
      }
      property_franchise_current: {
        Row: {
          created_at: string | null
          franchise_id: string | null
          is_current: boolean | null
          property_id: string | null
          retired_at: string | null
          retired_reason: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          franchise_id?: string | null
          is_current?: boolean | null
          property_id?: string | null
          retired_at?: string | null
          retired_reason?: string | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          franchise_id?: string | null
          is_current?: boolean | null
          property_id?: string | null
          retired_at?: string | null
          retired_reason?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "property_franchise_franchise_id_fkey"
            columns: ["franchise_id"]
            isOneToOne: false
            referencedRelation: "franchise"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_franchise_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "property"
            referencedColumns: ["id"]
          },
        ]
      }
      property_style_guide_current: {
        Row: {
          created_at: string | null
          is_current: boolean | null
          property_id: string | null
          retired_at: string | null
          retired_reason: string | null
          style_guide_id: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          is_current?: boolean | null
          property_id?: string | null
          retired_at?: string | null
          retired_reason?: string | null
          style_guide_id?: string | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          is_current?: boolean | null
          property_id?: string | null
          retired_at?: string | null
          retired_reason?: string | null
          style_guide_id?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "property_style_guide_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "property"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "property_style_guide_style_guide_id_fkey"
            columns: ["style_guide_id"]
            isOneToOne: false
            referencedRelation: "style_guide"
            referencedColumns: ["id"]
          },
        ]
      }
      style_guide_character_current: {
        Row: {
          character_id: string | null
          created_at: string | null
          is_current: boolean | null
          metadata: Json | null
          retired_at: string | null
          retired_reason: string | null
          style_guide_id: string | null
        }
        ComputedFields: never
        Insert: {
          character_id?: string | null
          created_at?: string | null
          is_current?: boolean | null
          metadata?: Json | null
          retired_at?: string | null
          retired_reason?: string | null
          style_guide_id?: string | null
        }
        Update: {
          character_id?: string | null
          created_at?: string | null
          is_current?: boolean | null
          metadata?: Json | null
          retired_at?: string | null
          retired_reason?: string | null
          style_guide_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "style_guide_character_style_guide_id_fkey"
            columns: ["style_guide_id"]
            isOneToOne: false
            referencedRelation: "style_guide"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      admin_upsert_ai_provider_rule: {
        Args: {
          p_evidence_url?: string
          p_image_input?: boolean
          p_json_object?: boolean
          p_json_schema?: boolean
          p_max_output?: number
          p_model_id: string
          p_notes?: string
          p_observed_at?: string
          p_provider_slug: string
          p_reporting_app?: string
          p_request_tips?: Json
          p_status: string
          p_task_scope: string
          p_tools?: boolean
        }
        Returns: number
      }
      claim_factory_approval_form_ocr: {
        Args: { p_limit?: number }
        Returns: {
          extracted_aliases: string[] | null
          extracted_expires_on: string | null
          extracted_form_reference: string | null
          extracted_issued_on: string | null
          extracted_name: string | null
          extracted_number: string | null
          factory_id: string
          file_name: string | null
          id: string
          ocr_attempts: number
          ocr_claimed_at: string | null
          ocr_engine: string | null
          ocr_error: string | null
          ocr_processed_at: string | null
          ocr_status: string
          ocr_text: string | null
          program: string
          storage_bucket: string
          storage_path: string
          uploaded_at: string
          uploaded_by: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "factory_approval_form"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_ai_model_routes: { Args: { p_app_slug: string }; Returns: Json }
      get_app_ai_runtime_config: { Args: { p_app_slug: string }; Returns: Json }
      get_designflow_ai_model_routes: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_oracle_ai_model_routes: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_oracle_ai_provider_keys: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_oracle_ai_routing: { Args: Record<PropertyKey, never>; Returns: Json }
      match_customer: {
        Args: {
          match_threshold?: number
          p_domain?: string
          p_name: string
          review_threshold?: number
        }
        Returns: {
          match_id: string
          review_id: string
          review_sim: number
        }[]
      }
      merge_customer: {
        Args: {
          p_alias_loser_name?: boolean
          p_loser: string
          p_survivor: string
        }
        Returns: undefined
      }
      merge_factory: {
        Args: {
          p_alias_loser_name?: boolean
          p_loser: string
          p_survivor: string
        }
        Returns: undefined
      }
      normalize_popsg_property_observation: {
        Args: { p_input: string }
        Returns: string
      }
      queue_factory_approval_reminders: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      reconcile_merge_extension_row: {
        Args: {
          p_key_column: string
          p_loser: string
          p_survivor: string
          p_table: unknown
        }
        Returns: undefined
      }
      record_ai_provider_prices: {
        Args: { p_checked_at?: string; p_model_id: string; p_prices: Json }
        Returns: number
      }
      record_factory_approval_form_ocr: {
        Args: {
          p_aliases?: string[]
          p_engine?: string
          p_error?: string
          p_expires_on: string
          p_form_id: string
          p_form_reference?: string
          p_issued_on?: string
          p_name: string
          p_number: string
          p_ocr_text: string
        }
        Returns: undefined
      }
      refresh_property_submission_name: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      report_ai_devops_provider_observation: {
        Args: {
          p_detail: string
          p_model_id: string
          p_outcome: string
          p_provider_slug: string
        }
        Returns: number
      }
      report_ai_provider_observation: {
        Args: {
          p_detail?: string
          p_model_id: string
          p_outcome: string
          p_provider_slug: string
          p_reporting_app: string
          p_task_scope: string
        }
        Returns: number
      }
      report_monitor_ai_provider_observation: {
        Args: {
          p_detail: string
          p_model_id: string
          p_outcome: string
          p_provider_slug: string
        }
        Returns: number
      }
      report_oracle_ai_provider_observation: {
        Args: {
          p_detail: string
          p_model_id: string
          p_outcome: string
          p_provider_slug: string
          p_task_scope: string
        }
        Returns: number
      }
      submission_property_label: {
        Args: { p_id: string; p_source: string }
        Returns: string
      }
      upsert_ai_provider_rule: {
        Args: {
          p_evidence_url?: string
          p_image_input?: boolean
          p_json_object?: boolean
          p_json_schema?: boolean
          p_max_output?: number
          p_model_id: string
          p_notes?: string
          p_observed_at?: string
          p_provider_slug: string
          p_reporting_app: string
          p_request_tips?: Json
          p_status: string
          p_task_scope: string
          p_tools?: boolean
        }
        Returns: number
      }
    }
    Enums: {
      relationship_evidence_kind:
        | "direct_source_assertion"
        | "inferred"
        | "co_occurrence"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      admin_config: {
        Row: {
          key: string
          updated_at: string
          updated_by: string | null
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          key: string
          updated_at?: string
          updated_by?: string | null
          value: NonNullable<Json>
        }
        Update: {
          key?: string
          updated_at?: string
          updated_by?: string | null
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      agent_pairings: {
        Row: {
          agent_name: string
          agent_registration_id: string | null
          agent_type: string
          consumed_at: string | null
          consumed_by_agent_id: string | null
          created_at: string
          created_by: string | null
          expires_at: string
          id: string
          pairing_code: string
          status: string
        }
        ComputedFields: never
        Insert: {
          agent_name?: string
          agent_registration_id?: string | null
          agent_type: string
          consumed_at?: string | null
          consumed_by_agent_id?: string | null
          created_at?: string
          created_by?: string | null
          expires_at: string
          id?: string
          pairing_code: string
          status?: string
        }
        Update: {
          agent_name?: string
          agent_registration_id?: string | null
          agent_type?: string
          consumed_at?: string | null
          consumed_by_agent_id?: string | null
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          pairing_code?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_pairings_agent_registration_id_fkey"
            columns: ["agent_registration_id"]
            isOneToOne: false
            referencedRelation: "agent_registrations"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_registrations: {
        Row: {
          agent_key_hash: string
          agent_name: string
          agent_type: string
          created_at: string
          id: string
          last_heartbeat: string | null
          metadata: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          agent_key_hash: string
          agent_name: string
          agent_type?: string
          created_at?: string
          id?: string
          last_heartbeat?: string | null
          metadata?: NonNullable<Json>
        }
        Update: {
          agent_key_hash?: string
          agent_name?: string
          agent_type?: string
          created_at?: string
          id?: string
          last_heartbeat?: string | null
          metadata?: NonNullable<Json>
        }
        Relationships: []
      }
      agent_request_kinds: {
        Row: {
          agent_types: string[]
          kind: string
          lease_seconds: number
          max_tries: number
          single_open: boolean
        }
        ComputedFields: never
        Insert: {
          agent_types: string[]
          kind: string
          lease_seconds?: number
          max_tries?: number
          single_open?: boolean
        }
        Update: {
          agent_types?: string[]
          kind?: string
          lease_seconds?: number
          max_tries?: number
          single_open?: boolean
        }
        Relationships: []
      }
      agent_requests: {
        Row: {
          created_at: string
          error: string | null
          finished_at: string | null
          id: string
          kind: string
          lease_ends_at: string | null
          lease_seconds: number
          max_tries: number
          payload: NonNullable<Json>
          progress: Json | null
          requested_by: string | null
          result: Json | null
          single_open: boolean
          status: string
          taken_at: string | null
          taken_by: string | null
          target_agent_id: string | null
          target_agent_type: string | null
          tries: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error?: string | null
          finished_at?: string | null
          id?: string
          kind: string
          lease_ends_at?: string | null
          lease_seconds: number
          max_tries: number
          payload?: NonNullable<Json>
          progress?: Json | null
          requested_by?: string | null
          result?: Json | null
          single_open: boolean
          status?: string
          taken_at?: string | null
          taken_by?: string | null
          target_agent_id?: string | null
          target_agent_type?: string | null
          tries?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          error?: string | null
          finished_at?: string | null
          id?: string
          kind?: string
          lease_ends_at?: string | null
          lease_seconds?: number
          max_tries?: number
          payload?: NonNullable<Json>
          progress?: Json | null
          requested_by?: string | null
          result?: Json | null
          single_open?: boolean
          status?: string
          taken_at?: string | null
          taken_by?: string | null
          target_agent_id?: string | null
          target_agent_type?: string | null
          tries?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_requests_kind_fkey"
            columns: ["kind"]
            isOneToOne: false
            referencedRelation: "agent_request_kinds"
            referencedColumns: ["kind"]
          },
        ]
      }
      ai_sentinel_cleanup_log: {
        Row: {
          ai_asset_id: string
          ai_filename: string
          ai_relative_path: string
          created_at: string | null
          id: string
          replacement_asset_id: string | null
          replacement_filename: string | null
          replacement_had_thumbnail: boolean | null
          replacement_queued_for_thumbnail: boolean | null
          replacement_relative_path: string | null
        }
        ComputedFields: never
        Insert: {
          ai_asset_id: string
          ai_filename: string
          ai_relative_path: string
          created_at?: string | null
          id?: string
          replacement_asset_id?: string | null
          replacement_filename?: string | null
          replacement_had_thumbnail?: boolean | null
          replacement_queued_for_thumbnail?: boolean | null
          replacement_relative_path?: string | null
        }
        Update: {
          ai_asset_id?: string
          ai_filename?: string
          ai_relative_path?: string
          created_at?: string | null
          id?: string
          replacement_asset_id?: string | null
          replacement_filename?: string | null
          replacement_had_thumbnail?: boolean | null
          replacement_queued_for_thumbnail?: boolean | null
          replacement_relative_path?: string | null
        }
        Relationships: []
      }
      ai_tag_bakeoff_results: {
        Row: {
          ai_description: string | null
          asset_id: string
          character_ids: string[]
          character_names: string[]
          completion_tokens: number | null
          cost_usd: number | null
          created_at: string
          error_message: string | null
          id: string
          latency_ms: number | null
          model_id: string
          model_slot: string
          pricing_snapshot: Json | null
          prompt_tokens: number | null
          property_id: string | null
          property_name: string | null
          raw_output: Json | null
          run_id: string
          status: string
          tags: string[]
          total_tokens: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ai_description?: string | null
          asset_id: string
          character_ids?: string[]
          character_names?: string[]
          completion_tokens?: number | null
          cost_usd?: number | null
          created_at?: string
          error_message?: string | null
          id?: string
          latency_ms?: number | null
          model_id: string
          model_slot: string
          pricing_snapshot?: Json | null
          prompt_tokens?: number | null
          property_id?: string | null
          property_name?: string | null
          raw_output?: Json | null
          run_id: string
          status?: string
          tags?: string[]
          total_tokens?: number | null
          updated_at?: string
        }
        Update: {
          ai_description?: string | null
          asset_id?: string
          character_ids?: string[]
          character_names?: string[]
          completion_tokens?: number | null
          cost_usd?: number | null
          created_at?: string
          error_message?: string | null
          id?: string
          latency_ms?: number | null
          model_id?: string
          model_slot?: string
          pricing_snapshot?: Json | null
          prompt_tokens?: number | null
          property_id?: string | null
          property_name?: string | null
          raw_output?: Json | null
          run_id?: string
          status?: string
          tags?: string[]
          total_tokens?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_tag_bakeoff_results_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_tag_bakeoff_results_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "ai_tag_bakeoff_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_tag_bakeoff_reviews: {
        Row: {
          asset_id: string
          field: string
          id: string
          notes: string | null
          reviewed_at: string
          reviewed_by: string | null
          run_id: string
          scores: NonNullable<Json>
          winner_slot: string | null
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          field: string
          id?: string
          notes?: string | null
          reviewed_at?: string
          reviewed_by?: string | null
          run_id: string
          scores?: NonNullable<Json>
          winner_slot?: string | null
        }
        Update: {
          asset_id?: string
          field?: string
          id?: string
          notes?: string | null
          reviewed_at?: string
          reviewed_by?: string | null
          run_id?: string
          scores?: NonNullable<Json>
          winner_slot?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_tag_bakeoff_reviews_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_tag_bakeoff_reviews_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "ai_tag_bakeoff_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_tag_bakeoff_runs: {
        Row: {
          asset_ids: string[]
          completed_at: string | null
          created_at: string
          created_by: string | null
          id: string
          model_a: string
          model_b: string
          model_c: string
          model_d: string | null
          model_e: string | null
          name: string
          sample_size: number
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          asset_ids?: string[]
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          model_a: string
          model_b: string
          model_c: string
          model_d?: string | null
          model_e?: string | null
          name: string
          sample_size?: number
          status?: string
          updated_at?: string
        }
        Update: {
          asset_ids?: string[]
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          model_a?: string
          model_b?: string
          model_c?: string
          model_d?: string | null
          model_e?: string | null
          name?: string
          sample_size?: number
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      app_access: {
        Row: {
          app: Database["public"]["Enums"]["app_name"]
          granted_at: string
          granted_by: string | null
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          app: Database["public"]["Enums"]["app_name"]
          granted_at?: string
          granted_by?: string | null
          id?: string
          user_id: string
        }
        Update: {
          app?: Database["public"]["Enums"]["app_name"]
          granted_at?: string
          granted_by?: string | null
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "app_access_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      asset_characters: {
        Row: {
          asset_id: string
          character_id: string
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          character_id: string
        }
        Update: {
          asset_id?: string
          character_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "asset_characters_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      asset_checkouts: {
        Row: {
          asset_id: string
          checked_in_at: string | null
          checked_out_at: string
          checkin_hash: string | null
          checkin_size: number | null
          created_at: string
          device_id: string | null
          error_message: string | null
          expected_quick_hash: string | null
          final_hash: string | null
          final_size: number | null
          id: string
          last_helper_heartbeat_at: string | null
          redrive_count: number
          redrive_requested: boolean
          resolution: string | null
          seafile_library_id: string | null
          seafile_path: string | null
          source_hash: string
          source_local_path: string | null
          source_provider: string | null
          source_size: number
          source_version: string | null
          status: Database["public"]["Enums"]["checkout_status"]
          synology_upload_user: string | null
          updated_at: string
          upload_method: string | null
          user_id: string
          verified_at: string | null
          verify_attempts: number
          verify_deadline_at: string | null
          verify_error: string | null
          verify_failed_at: string | null
          verify_last_attempt_at: string | null
          verify_resolve_at: string | null
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          checked_in_at?: string | null
          checked_out_at?: string
          checkin_hash?: string | null
          checkin_size?: number | null
          created_at?: string
          device_id?: string | null
          error_message?: string | null
          expected_quick_hash?: string | null
          final_hash?: string | null
          final_size?: number | null
          id?: string
          last_helper_heartbeat_at?: string | null
          redrive_count?: number
          redrive_requested?: boolean
          resolution?: string | null
          seafile_library_id?: string | null
          seafile_path?: string | null
          source_hash: string
          source_local_path?: string | null
          source_provider?: string | null
          source_size: number
          source_version?: string | null
          status?: Database["public"]["Enums"]["checkout_status"]
          synology_upload_user?: string | null
          updated_at?: string
          upload_method?: string | null
          user_id: string
          verified_at?: string | null
          verify_attempts?: number
          verify_deadline_at?: string | null
          verify_error?: string | null
          verify_failed_at?: string | null
          verify_last_attempt_at?: string | null
          verify_resolve_at?: string | null
        }
        Update: {
          asset_id?: string
          checked_in_at?: string | null
          checked_out_at?: string
          checkin_hash?: string | null
          checkin_size?: number | null
          created_at?: string
          device_id?: string | null
          error_message?: string | null
          expected_quick_hash?: string | null
          final_hash?: string | null
          final_size?: number | null
          id?: string
          last_helper_heartbeat_at?: string | null
          redrive_count?: number
          redrive_requested?: boolean
          resolution?: string | null
          seafile_library_id?: string | null
          seafile_path?: string | null
          source_hash?: string
          source_local_path?: string | null
          source_provider?: string | null
          source_size?: number
          source_version?: string | null
          status?: Database["public"]["Enums"]["checkout_status"]
          synology_upload_user?: string | null
          updated_at?: string
          upload_method?: string | null
          user_id?: string
          verified_at?: string | null
          verify_attempts?: number
          verify_deadline_at?: string | null
          verify_error?: string | null
          verify_failed_at?: string | null
          verify_last_attempt_at?: string | null
          verify_resolve_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "asset_checkouts_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "asset_checkouts_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "helper_devices"
            referencedColumns: ["id"]
          },
        ]
      }
      asset_designer_sheet_backup: {
        Row: {
          asset_id: string
          backed_up_at: string
          designer_name: string | null
          technical_designer_name: string | null
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          backed_up_at?: string
          designer_name?: string | null
          technical_designer_name?: string | null
        }
        Update: {
          asset_id?: string
          backed_up_at?: string
          designer_name?: string | null
          technical_designer_name?: string | null
        }
        Relationships: []
      }
      asset_effective_tags: {
        Row: {
          asset_id: string
          scope: string
          tag: string
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          scope: string
          tag: string
        }
        Update: {
          asset_id?: string
          scope?: string
          tag?: string
        }
        Relationships: [
          {
            foreignKeyName: "asset_effective_tags_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      asset_licensor_characters: {
        Row: {
          asset_id: string
          character_id: string
          model: string | null
          source: string
          tagged_at: string
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          character_id: string
          model?: string | null
          source?: string
          tagged_at?: string
        }
        Update: {
          asset_id?: string
          character_id?: string
          model?: string | null
          source?: string
          tagged_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "asset_licensor_characters_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      asset_path_history: {
        Row: {
          asset_id: string
          detected_at: string
          id: string
          new_relative_path: string
          old_relative_path: string
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          detected_at?: string
          id?: string
          new_relative_path: string
          old_relative_path: string
        }
        Update: {
          asset_id?: string
          detected_at?: string
          id?: string
          new_relative_path?: string
          old_relative_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "asset_path_history_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      asset_tags: {
        Row: {
          asset_id: string
          category: string
          confidence: number | null
          created_at: string
          created_by: string | null
          evidence: NonNullable<Json>
          id: string
          model: string | null
          rejected_at: string | null
          rejected_by: string | null
          source: string
          status: string
          tag: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          category: string
          confidence?: number | null
          created_at?: string
          created_by?: string | null
          evidence?: NonNullable<Json>
          id?: string
          model?: string | null
          rejected_at?: string | null
          rejected_by?: string | null
          source?: string
          status: string
          tag: string
          updated_at?: string
        }
        Update: {
          asset_id?: string
          category?: string
          confidence?: number | null
          created_at?: string
          created_by?: string | null
          evidence?: NonNullable<Json>
          id?: string
          model?: string | null
          rejected_at?: string | null
          rejected_by?: string | null
          source?: string
          status?: string
          tag?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "asset_tags_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      assets: {
        Row: {
          ai_description: string | null
          ai_model: string | null
          ai_tagged_at: string | null
          art_source: Database["public"]["Enums"]["art_source"] | null
          artboards: number | null
          asset_type: Database["public"]["Enums"]["asset_type"] | null
          big_theme: string | null
          content_sha256: string | null
          content_type: string | null
          cover_description: string | null
          created_at: string
          customer: string | null
          customer_id: string | null
          design_ref: string | null
          design_style: string | null
          designer_name: string | null
          division_code: string | null
          division_name: string | null
          file_created_at: string | null
          file_missing_at: string | null
          file_size: number | null
          file_type: Database["public"]["Enums"]["file_type"]
          filename: string
          freelancer_name: string | null
          height: number | null
          hires_url: string | null
          id: string
          ingested_at: string | null
          is_deleted: boolean | null
          is_licensed: boolean | null
          last_scanned_at: string | null
          last_seen_at: string
          licensor_code: string | null
          licensor_id: string | null
          licensor_name: string | null
          little_theme: string | null
          mg01_code: string | null
          mg01_name: string | null
          mg02_code: string | null
          mg02_name: string | null
          mg03_code: string | null
          mg03_name: string | null
          modified_at: string
          nas_ino: number | null
          nas_volume: string | null
          pdf_page2_url: string | null
          primary_sort_tier: number
          product_category: string | null
          product_dimensions: string | null
          product_material: string[] | null
          product_subtype_id: string | null
          program: string | null
          property_code: string | null
          property_id: string | null
          property_name: string | null
          quick_hash: string
          quick_hash_version: number
          relative_path: string
          scene_description: string | null
          size_code: string | null
          size_name: string | null
          sku: string | null
          sku_sequence: string | null
          stage: string | null
          status: Database["public"]["Enums"]["asset_status"] | null
          style_group_changed_at: string
          style_group_id: string | null
          tags: string[]
          technical_designer_name: string | null
          thumbnail_error: string | null
          thumbnail_url: string | null
          updated_at: string | null
          width: number | null
          workflow_status: Database["public"]["Enums"]["workflow_status"] | null
        }
        ComputedFields: never
        Insert: {
          ai_description?: string | null
          ai_model?: string | null
          ai_tagged_at?: string | null
          art_source?: Database["public"]["Enums"]["art_source"] | null
          artboards?: number | null
          asset_type?: Database["public"]["Enums"]["asset_type"] | null
          big_theme?: string | null
          content_sha256?: string | null
          content_type?: string | null
          cover_description?: string | null
          created_at?: string
          customer?: string | null
          customer_id?: string | null
          design_ref?: string | null
          design_style?: string | null
          designer_name?: string | null
          division_code?: string | null
          division_name?: string | null
          file_created_at?: string | null
          file_missing_at?: string | null
          file_size?: number | null
          file_type: Database["public"]["Enums"]["file_type"]
          filename: string
          freelancer_name?: string | null
          height?: number | null
          hires_url?: string | null
          id?: string
          ingested_at?: string | null
          is_deleted?: boolean | null
          is_licensed?: boolean | null
          last_scanned_at?: string | null
          last_seen_at?: string
          licensor_code?: string | null
          licensor_id?: string | null
          licensor_name?: string | null
          little_theme?: string | null
          mg01_code?: string | null
          mg01_name?: string | null
          mg02_code?: string | null
          mg02_name?: string | null
          mg03_code?: string | null
          mg03_name?: string | null
          modified_at: string
          nas_ino?: number | null
          nas_volume?: string | null
          pdf_page2_url?: string | null
          primary_sort_tier?: number
          product_category?: string | null
          product_dimensions?: string | null
          product_material?: string[] | null
          product_subtype_id?: string | null
          program?: string | null
          property_code?: string | null
          property_id?: string | null
          property_name?: string | null
          quick_hash: string
          quick_hash_version?: number
          relative_path: string
          scene_description?: string | null
          size_code?: string | null
          size_name?: string | null
          sku?: string | null
          sku_sequence?: string | null
          stage?: string | null
          status?: Database["public"]["Enums"]["asset_status"] | null
          style_group_changed_at?: string
          style_group_id?: string | null
          tags?: string[]
          technical_designer_name?: string | null
          thumbnail_error?: string | null
          thumbnail_url?: string | null
          updated_at?: string | null
          width?: number | null
          workflow_status?:
            | Database["public"]["Enums"]["workflow_status"]
            | null
        }
        Update: {
          ai_description?: string | null
          ai_model?: string | null
          ai_tagged_at?: string | null
          art_source?: Database["public"]["Enums"]["art_source"] | null
          artboards?: number | null
          asset_type?: Database["public"]["Enums"]["asset_type"] | null
          big_theme?: string | null
          content_sha256?: string | null
          content_type?: string | null
          cover_description?: string | null
          created_at?: string
          customer?: string | null
          customer_id?: string | null
          design_ref?: string | null
          design_style?: string | null
          designer_name?: string | null
          division_code?: string | null
          division_name?: string | null
          file_created_at?: string | null
          file_missing_at?: string | null
          file_size?: number | null
          file_type?: Database["public"]["Enums"]["file_type"]
          filename?: string
          freelancer_name?: string | null
          height?: number | null
          hires_url?: string | null
          id?: string
          ingested_at?: string | null
          is_deleted?: boolean | null
          is_licensed?: boolean | null
          last_scanned_at?: string | null
          last_seen_at?: string
          licensor_code?: string | null
          licensor_id?: string | null
          licensor_name?: string | null
          little_theme?: string | null
          mg01_code?: string | null
          mg01_name?: string | null
          mg02_code?: string | null
          mg02_name?: string | null
          mg03_code?: string | null
          mg03_name?: string | null
          modified_at?: string
          nas_ino?: number | null
          nas_volume?: string | null
          pdf_page2_url?: string | null
          primary_sort_tier?: number
          product_category?: string | null
          product_dimensions?: string | null
          product_material?: string[] | null
          product_subtype_id?: string | null
          program?: string | null
          property_code?: string | null
          property_id?: string | null
          property_name?: string | null
          quick_hash?: string
          quick_hash_version?: number
          relative_path?: string
          scene_description?: string | null
          size_code?: string | null
          size_name?: string | null
          sku?: string | null
          sku_sequence?: string | null
          stage?: string | null
          status?: Database["public"]["Enums"]["asset_status"] | null
          style_group_changed_at?: string
          style_group_id?: string | null
          tags?: string[]
          technical_designer_name?: string | null
          thumbnail_error?: string | null
          thumbnail_url?: string | null
          updated_at?: string | null
          width?: number | null
          workflow_status?:
            | Database["public"]["Enums"]["workflow_status"]
            | null
        }
        Relationships: [
          {
            foreignKeyName: "assets_product_subtype_id_fkey"
            columns: ["product_subtype_id"]
            isOneToOne: false
            referencedRelation: "product_subtypes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assets_style_group_id_fkey"
            columns: ["style_group_id"]
            isOneToOne: false
            referencedRelation: "style_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      bulk_operation_runs: {
        Row: {
          ended_at: string | null
          error: string | null
          id: string
          operation: string
          progress: NonNullable<Json>
          reason_code: string | null
          recorded_at: string
          run_id: string
          source_status: string | null
          stage: string | null
          started_at: string
          status: string
          succeeded: boolean
        }
        ComputedFields: never
        Insert: {
          ended_at?: string | null
          error?: string | null
          id?: string
          operation: string
          progress?: NonNullable<Json>
          reason_code?: string | null
          recorded_at?: string
          run_id: string
          source_status?: string | null
          stage?: string | null
          started_at: string
          status: string
          succeeded?: never
        }
        Update: {
          ended_at?: string | null
          error?: string | null
          id?: string
          operation?: string
          progress?: NonNullable<Json>
          reason_code?: string | null
          recorded_at?: string
          run_id?: string
          source_status?: string | null
          stage?: string | null
          started_at?: string
          status?: string
          succeeded?: never
        }
        Relationships: []
      }
      dam_search_documents: {
        Row: {
          asset_id: string | null
          content_sha256: string
          customer: string | null
          default_visible_member_count: number | null
          default_visible_min_date: string | null
          document_type: string
          embedding: string | null
          embedding_attempts: number
          embedding_error: string | null
          embedding_error_category: string | null
          embedding_lease_expires_at: string | null
          embedding_lease_owner: string | null
          embedding_lease_token: string | null
          embedding_max_attempts: number
          embedding_model: string | null
          embedding_next_retry_at: string | null
          embedding_updated_at: string | null
          entity_id: string
          has_default_visible_member: boolean | null
          indexed_at: string
          metadata: NonNullable<Json>
          path: string
          program: string | null
          search_text: string
          search_tsv: unknown
          source_updated_at: string | null
          style_group_id: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          asset_id?: string | null
          content_sha256?: string
          customer?: string | null
          default_visible_member_count?: number | null
          default_visible_min_date?: string | null
          document_type: string
          embedding?: string | null
          embedding_attempts?: number
          embedding_error?: string | null
          embedding_error_category?: string | null
          embedding_lease_expires_at?: string | null
          embedding_lease_owner?: string | null
          embedding_lease_token?: string | null
          embedding_max_attempts?: number
          embedding_model?: string | null
          embedding_next_retry_at?: string | null
          embedding_updated_at?: string | null
          entity_id: string
          has_default_visible_member?: boolean | null
          indexed_at?: string
          metadata?: NonNullable<Json>
          path?: string
          program?: string | null
          search_text?: string
          search_tsv?: never
          source_updated_at?: string | null
          style_group_id?: string | null
          title?: string
        }
        Update: {
          asset_id?: string | null
          content_sha256?: string
          customer?: string | null
          default_visible_member_count?: number | null
          default_visible_min_date?: string | null
          document_type?: string
          embedding?: string | null
          embedding_attempts?: number
          embedding_error?: string | null
          embedding_error_category?: string | null
          embedding_lease_expires_at?: string | null
          embedding_lease_owner?: string | null
          embedding_lease_token?: string | null
          embedding_max_attempts?: number
          embedding_model?: string | null
          embedding_next_retry_at?: string | null
          embedding_updated_at?: string | null
          entity_id?: string
          has_default_visible_member?: boolean | null
          indexed_at?: string
          metadata?: NonNullable<Json>
          path?: string
          program?: string | null
          search_text?: string
          search_tsv?: never
          source_updated_at?: string | null
          style_group_id?: string | null
          title?: string
        }
        Relationships: []
      }
      dam_search_keys: {
        Row: {
          asset_id: string | null
          customer: string | null
          document_type: string
          entity_id: string
          path: string
          program: string | null
          search_tsv: unknown
          search_tsv_en: unknown
          style_group_id: string | null
          title: string
          title_key: string
          title_tsv: unknown
        }
        ComputedFields: never
        Insert: {
          asset_id?: string | null
          customer?: string | null
          document_type: string
          entity_id: string
          path: string
          program?: string | null
          search_tsv: unknown
          search_tsv_en?: unknown
          style_group_id?: string | null
          title: string
          title_key: string
          title_tsv: unknown
        }
        Update: {
          asset_id?: string | null
          customer?: string | null
          document_type?: string
          entity_id?: string
          path?: string
          program?: string | null
          search_tsv?: unknown
          search_tsv_en?: unknown
          style_group_id?: string | null
          title?: string
          title_key?: string
          title_tsv?: unknown
        }
        Relationships: []
      }
      dam_search_synonyms: {
        Row: {
          created_at: string
          expansion: string
          is_active: boolean
          note: string | null
          search_term: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expansion: string
          is_active?: boolean
          note?: string | null
          search_term: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          expansion?: string
          is_active?: boolean
          note?: string | null
          search_term?: string
          updated_at?: string
        }
        Relationships: []
      }
      erp_enrichment_log: {
        Row: {
          applied_at: string
          confidence: number | null
          field_name: string
          id: string
          new_value: string | null
          old_value: string | null
          run_id: string | null
          source: string
          target_id: string
          target_type: string
        }
        ComputedFields: never
        Insert: {
          applied_at?: string
          confidence?: number | null
          field_name: string
          id?: string
          new_value?: string | null
          old_value?: string | null
          run_id?: string | null
          source: string
          target_id: string
          target_type: string
        }
        Update: {
          applied_at?: string
          confidence?: number | null
          field_name?: string
          id?: string
          new_value?: string | null
          old_value?: string | null
          run_id?: string | null
          source?: string
          target_id?: string
          target_type?: string
        }
        Relationships: []
      }
      erp_sync_runs: {
        Row: {
          created_by: string | null
          ended_at: string | null
          error_samples: Json | null
          id: string
          run_metadata: Json | null
          started_at: string
          status: string
          total_errors: number | null
          total_fetched: number | null
          total_upserted: number | null
        }
        ComputedFields: never
        Insert: {
          created_by?: string | null
          ended_at?: string | null
          error_samples?: Json | null
          id?: string
          run_metadata?: Json | null
          started_at?: string
          status?: string
          total_errors?: number | null
          total_fetched?: number | null
          total_upserted?: number | null
        }
        Update: {
          created_by?: string | null
          ended_at?: string | null
          error_samples?: Json | null
          id?: string
          run_metadata?: Json | null
          started_at?: string
          status?: string
          total_errors?: number | null
          total_fetched?: number | null
          total_upserted?: number | null
        }
        Relationships: []
      }
      helper_devices: {
        Row: {
          device_name: string
          device_os: string
          helper_version: string
          id: string
          last_seen_at: string
          registered_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          device_name: string
          device_os: string
          helper_version: string
          id?: string
          last_seen_at?: string
          registered_at?: string
          user_id: string
        }
        Update: {
          device_name?: string
          device_os?: string
          helper_version?: string
          id?: string
          last_seen_at?: string
          registered_at?: string
          user_id?: string
        }
        Relationships: []
      }
      helper_tokens: {
        Row: {
          action: string
          asset_id: string | null
          checkout_id: string | null
          consumed_at: string | null
          created_at: string
          expires_at: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          asset_id?: string | null
          checkout_id?: string | null
          consumed_at?: string | null
          created_at?: string
          expires_at: string
          id: string
          user_id: string
        }
        Update: {
          action?: string
          asset_id?: string | null
          checkout_id?: string | null
          consumed_at?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "helper_tokens_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "helper_tokens_checkout_id_fkey"
            columns: ["checkout_id"]
            isOneToOne: false
            referencedRelation: "asset_checkouts"
            referencedColumns: ["id"]
          },
        ]
      }
      hts_rag_debate_runs: {
        Row: {
          attempt_count: number
          case_packet_hash: string
          claimed_at: string | null
          claimed_by: string | null
          completed_at: string | null
          consensus_code: string | null
          created_at: string
          error_code: string | null
          error_detail: string | null
          evidence_expansion_count: number
          evidence_result: NonNullable<Json>
          gate_result: NonNullable<Json>
          id: string
          lease_expires_at: string | null
          luna_final_code: string | null
          luna_initial_code: string | null
          max_attempts: number
          policy_version: string
          precedent_id: string | null
          session_id: string
          source_determination_id: string
          spark_final_code: string | null
          spark_initial_code: string | null
          status: string
          stop_reason: string | null
          turn_count: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempt_count?: number
          case_packet_hash: string
          claimed_at?: string | null
          claimed_by?: string | null
          completed_at?: string | null
          consensus_code?: string | null
          created_at?: string
          error_code?: string | null
          error_detail?: string | null
          evidence_expansion_count?: number
          evidence_result?: NonNullable<Json>
          gate_result?: NonNullable<Json>
          id?: string
          lease_expires_at?: string | null
          luna_final_code?: string | null
          luna_initial_code?: string | null
          max_attempts?: number
          policy_version: string
          precedent_id?: string | null
          session_id: string
          source_determination_id: string
          spark_final_code?: string | null
          spark_initial_code?: string | null
          status?: string
          stop_reason?: string | null
          turn_count?: number
          updated_at?: string
        }
        Update: {
          attempt_count?: number
          case_packet_hash?: string
          claimed_at?: string | null
          claimed_by?: string | null
          completed_at?: string | null
          consensus_code?: string | null
          created_at?: string
          error_code?: string | null
          error_detail?: string | null
          evidence_expansion_count?: number
          evidence_result?: NonNullable<Json>
          gate_result?: NonNullable<Json>
          id?: string
          lease_expires_at?: string | null
          luna_final_code?: string | null
          luna_initial_code?: string | null
          max_attempts?: number
          policy_version?: string
          precedent_id?: string | null
          session_id?: string
          source_determination_id?: string
          spark_final_code?: string | null
          spark_initial_code?: string | null
          status?: string
          stop_reason?: string | null
          turn_count?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hts_rag_debate_runs_precedent_id_fkey"
            columns: ["precedent_id"]
            isOneToOne: false
            referencedRelation: "hts_rag_precedents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hts_rag_debate_runs_source_determination_id_fkey"
            columns: ["source_determination_id"]
            isOneToOne: false
            referencedRelation: "hts_rag_determinations"
            referencedColumns: ["id"]
          },
        ]
      }
      hts_rag_determinations: {
        Row: {
          classification_state: string
          comparison_category: string
          comparison_details: NonNullable<Json>
          comparison_key: string
          comparison_review_state: string
          completion_key: string | null
          created_at: string
          id: string
          method: string
          operative_eligible: boolean
          precedent_id: string | null
          product_example_id: string
          proposed_hts: string | null
          result_hash: string
          session_id: string | null
        }
        ComputedFields: never
        Insert: {
          classification_state: string
          comparison_category?: string
          comparison_details?: NonNullable<Json>
          comparison_key: string
          comparison_review_state?: string
          completion_key?: string | null
          created_at?: string
          id?: string
          method: string
          operative_eligible?: boolean
          precedent_id?: string | null
          product_example_id: string
          proposed_hts?: string | null
          result_hash: string
          session_id?: string | null
        }
        Update: {
          classification_state?: string
          comparison_category?: string
          comparison_details?: NonNullable<Json>
          comparison_key?: string
          comparison_review_state?: string
          completion_key?: string | null
          created_at?: string
          id?: string
          method?: string
          operative_eligible?: boolean
          precedent_id?: string | null
          product_example_id?: string
          proposed_hts?: string | null
          result_hash?: string
          session_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "hts_rag_determinations_precedent_id_fkey"
            columns: ["precedent_id"]
            isOneToOne: false
            referencedRelation: "hts_rag_precedents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hts_rag_determinations_product_example_id_fkey"
            columns: ["product_example_id"]
            isOneToOne: false
            referencedRelation: "hts_rag_product_examples"
            referencedColumns: ["id"]
          },
        ]
      }
      hts_rag_extraction_jobs: {
        Row: {
          attempt_count: number
          available_at: string
          claimed_at: string | null
          claimed_by: string | null
          completed_at: string | null
          created_at: string
          dead_letter_reason: string | null
          dead_lettered_at: string | null
          error_code: string | null
          extraction_version: string
          id: string
          input_hash: string
          max_attempts: number
          model_version: string
          parse_error_code: string | null
          parse_state: string
          product_example_id: string
          prompt_version: string
          raw_extraction: Json | null
          result_hash: string | null
          review_needed: boolean
          status: string
        }
        ComputedFields: never
        Insert: {
          attempt_count?: number
          available_at?: string
          claimed_at?: string | null
          claimed_by?: string | null
          completed_at?: string | null
          created_at?: string
          dead_letter_reason?: string | null
          dead_lettered_at?: string | null
          error_code?: string | null
          extraction_version: string
          id?: string
          input_hash: string
          max_attempts?: number
          model_version: string
          parse_error_code?: string | null
          parse_state?: string
          product_example_id: string
          prompt_version: string
          raw_extraction?: Json | null
          result_hash?: string | null
          review_needed?: boolean
          status?: string
        }
        Update: {
          attempt_count?: number
          available_at?: string
          claimed_at?: string | null
          claimed_by?: string | null
          completed_at?: string | null
          created_at?: string
          dead_letter_reason?: string | null
          dead_lettered_at?: string | null
          error_code?: string | null
          extraction_version?: string
          id?: string
          input_hash?: string
          max_attempts?: number
          model_version?: string
          parse_error_code?: string | null
          parse_state?: string
          product_example_id?: string
          prompt_version?: string
          raw_extraction?: Json | null
          result_hash?: string | null
          review_needed?: boolean
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "hts_rag_extraction_jobs_product_example_id_fkey"
            columns: ["product_example_id"]
            isOneToOne: false
            referencedRelation: "hts_rag_product_examples"
            referencedColumns: ["id"]
          },
        ]
      }
      hts_rag_precedent_rulings: {
        Row: {
          created_at: string
          final_relationship: string | null
          id: string
          precedent_id: string
          provisional_claim: string | null
          ruling_id: string
          source_status: string
          verifier_relevance: string
          verifier_result_hash: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          final_relationship?: string | null
          id?: string
          precedent_id: string
          provisional_claim?: string | null
          ruling_id: string
          source_status?: string
          verifier_relevance?: string
          verifier_result_hash?: string | null
        }
        Update: {
          created_at?: string
          final_relationship?: string | null
          id?: string
          precedent_id?: string
          provisional_claim?: string | null
          ruling_id?: string
          source_status?: string
          verifier_relevance?: string
          verifier_result_hash?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "hts_rag_precedent_rulings_precedent_id_fkey"
            columns: ["precedent_id"]
            isOneToOne: false
            referencedRelation: "hts_rag_precedents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hts_rag_precedent_rulings_ruling_id_fkey"
            columns: ["ruling_id"]
            isOneToOne: false
            referencedRelation: "hts_rag_rulings"
            referencedColumns: ["id"]
          },
        ]
      }
      hts_rag_precedents: {
        Row: {
          classification_state: string
          classifier_model: string
          confidence_components: NonNullable<Json>
          conflicts: NonNullable<Json>
          created_at: string
          decision_card_candidate: boolean
          exclusions_checked: NonNullable<Json>
          extraction_version: string
          fixture_hash: string
          fixture_version: string
          id: string
          input_hash: string
          missing_critical_facts: NonNullable<Json>
          negative_attributes: NonNullable<Json>
          normalized_facts: NonNullable<Json>
          operative_eligible: boolean
          plausible_headings: NonNullable<Json>
          positive_attributes: NonNullable<Json>
          product_family: string
          promotion_basis: string
          promotion_debate_run_id: string | null
          promotion_gate_result: Json | null
          promotion_policy_version: string | null
          promotion_source_determination_id: string | null
          prompt_version: string
          proposed_hts: string | null
          raw_result_hash: string
          reasoning_summary: string | null
          review_state: string
          verifier_model: string
        }
        ComputedFields: never
        Insert: {
          classification_state: string
          classifier_model: string
          confidence_components?: NonNullable<Json>
          conflicts?: NonNullable<Json>
          created_at?: string
          decision_card_candidate?: boolean
          exclusions_checked?: NonNullable<Json>
          extraction_version: string
          fixture_hash: string
          fixture_version: string
          id?: string
          input_hash: string
          missing_critical_facts?: NonNullable<Json>
          negative_attributes?: NonNullable<Json>
          normalized_facts?: NonNullable<Json>
          operative_eligible?: boolean
          plausible_headings?: NonNullable<Json>
          positive_attributes?: NonNullable<Json>
          product_family: string
          promotion_basis?: string
          promotion_debate_run_id?: string | null
          promotion_gate_result?: Json | null
          promotion_policy_version?: string | null
          promotion_source_determination_id?: string | null
          prompt_version: string
          proposed_hts?: string | null
          raw_result_hash: string
          reasoning_summary?: string | null
          review_state?: string
          verifier_model: string
        }
        Update: {
          classification_state?: string
          classifier_model?: string
          confidence_components?: NonNullable<Json>
          conflicts?: NonNullable<Json>
          created_at?: string
          decision_card_candidate?: boolean
          exclusions_checked?: NonNullable<Json>
          extraction_version?: string
          fixture_hash?: string
          fixture_version?: string
          id?: string
          input_hash?: string
          missing_critical_facts?: NonNullable<Json>
          negative_attributes?: NonNullable<Json>
          normalized_facts?: NonNullable<Json>
          operative_eligible?: boolean
          plausible_headings?: NonNullable<Json>
          positive_attributes?: NonNullable<Json>
          product_family?: string
          promotion_basis?: string
          promotion_debate_run_id?: string | null
          promotion_gate_result?: Json | null
          promotion_policy_version?: string | null
          promotion_source_determination_id?: string | null
          prompt_version?: string
          proposed_hts?: string | null
          raw_result_hash?: string
          reasoning_summary?: string | null
          review_state?: string
          verifier_model?: string
        }
        Relationships: [
          {
            foreignKeyName: "hts_rag_precedents_promotion_debate_run_id_fkey"
            columns: ["promotion_debate_run_id"]
            isOneToOne: false
            referencedRelation: "hts_rag_debate_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hts_rag_precedents_promotion_source_determination_id_fkey"
            columns: ["promotion_source_determination_id"]
            isOneToOne: false
            referencedRelation: "hts_rag_determinations"
            referencedColumns: ["id"]
          },
        ]
      }
      hts_rag_product_examples: {
        Row: {
          created_at: string
          facts: NonNullable<Json>
          fixture_hash: string
          fixture_version: string
          id: string
          input_hash: string
          product_family: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          facts?: NonNullable<Json>
          fixture_hash: string
          fixture_version: string
          id?: string
          input_hash: string
          product_family: string
        }
        Update: {
          created_at?: string
          facts?: NonNullable<Json>
          fixture_hash?: string
          fixture_version?: string
          id?: string
          input_hash?: string
          product_family?: string
        }
        Relationships: []
      }
      hts_rag_product_family_allowlist: {
        Row: {
          created_at: string
          enabled: boolean
          enabled_at: string | null
          enabled_by: string | null
          product_family: string
          reason: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled?: boolean
          enabled_at?: string | null
          enabled_by?: string | null
          product_family: string
          reason?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          enabled_at?: string | null
          enabled_by?: string | null
          product_family?: string
          reason?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      hts_rag_provider_responses: {
        Row: {
          created_at: string
          determination_id: string | null
          enrichment_state: string
          extraction_job_id: string | null
          id: string
          model_version: string
          parse_error_code: string | null
          parse_state: string
          parsed_payload: Json | null
          persisted_at: string
          prompt_version: string
          provider: string
          raw_response: NonNullable<Json>
          raw_response_hash: string
          released_at: string | null
          request_hash: string
          session_id: string
          turn_index: number
          turn_role: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          determination_id?: string | null
          enrichment_state?: string
          extraction_job_id?: string | null
          id?: string
          model_version: string
          parse_error_code?: string | null
          parse_state?: string
          parsed_payload?: Json | null
          persisted_at?: string
          prompt_version: string
          provider: string
          raw_response: NonNullable<Json>
          raw_response_hash: string
          released_at?: string | null
          request_hash: string
          session_id: string
          turn_index: number
          turn_role: string
        }
        Update: {
          created_at?: string
          determination_id?: string | null
          enrichment_state?: string
          extraction_job_id?: string | null
          id?: string
          model_version?: string
          parse_error_code?: string | null
          parse_state?: string
          parsed_payload?: Json | null
          persisted_at?: string
          prompt_version?: string
          provider?: string
          raw_response?: NonNullable<Json>
          raw_response_hash?: string
          released_at?: string | null
          request_hash?: string
          session_id?: string
          turn_index?: number
          turn_role?: string
        }
        Relationships: [
          {
            foreignKeyName: "hts_rag_provider_responses_determination_id_fkey"
            columns: ["determination_id"]
            isOneToOne: false
            referencedRelation: "hts_rag_determinations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hts_rag_provider_responses_extraction_job_id_fkey"
            columns: ["extraction_job_id"]
            isOneToOne: false
            referencedRelation: "hts_rag_extraction_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      hts_rag_review_events: {
        Row: {
          action: string
          created_at: string
          id: string
          new_state: string | null
          notes: string | null
          prior_state: string | null
          reviewed_by: string | null
          subject_id: string
          subject_type: string
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          id?: string
          new_state?: string | null
          notes?: string | null
          prior_state?: string | null
          reviewed_by?: string | null
          subject_id: string
          subject_type: string
        }
        Update: {
          action?: string
          created_at?: string
          id?: string
          new_state?: string | null
          notes?: string | null
          prior_state?: string | null
          reviewed_by?: string | null
          subject_id?: string
          subject_type?: string
        }
        Relationships: []
      }
      hts_rag_rulings: {
        Row: {
          collection: string | null
          created_at: string
          fetched_at: string
          full_text: string
          full_text_hash: string
          id: string
          modified_by: NonNullable<Json>
          operationally_revoked: boolean
          revoked_by: NonNullable<Json>
          ruling_date: string | null
          ruling_number: string
          source_url: string | null
          subject: string | null
          tariffs: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          collection?: string | null
          created_at?: string
          fetched_at?: string
          full_text: string
          full_text_hash: string
          id?: string
          modified_by?: NonNullable<Json>
          operationally_revoked?: boolean
          revoked_by?: NonNullable<Json>
          ruling_date?: string | null
          ruling_number: string
          source_url?: string | null
          subject?: string | null
          tariffs?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          collection?: string | null
          created_at?: string
          fetched_at?: string
          full_text?: string
          full_text_hash?: string
          id?: string
          modified_by?: NonNullable<Json>
          operationally_revoked?: boolean
          revoked_by?: NonNullable<Json>
          ruling_date?: string | null
          ruling_number?: string
          source_url?: string | null
          subject?: string | null
          tariffs?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: []
      }
      hygiene_findings: {
        Row: {
          asset_id: string | null
          check_type: string
          created_at: string
          details: NonNullable<Json>
          filename: string
          found_at: string
          found_by_agent: string | null
          id: string
          relative_path: string
          review_notes: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          scan_session_id: string | null
          severity: string
          status: string
        }
        ComputedFields: never
        Insert: {
          asset_id?: string | null
          check_type: string
          created_at?: string
          details?: NonNullable<Json>
          filename: string
          found_at?: string
          found_by_agent?: string | null
          id?: string
          relative_path: string
          review_notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          scan_session_id?: string | null
          severity?: string
          status?: string
        }
        Update: {
          asset_id?: string | null
          check_type?: string
          created_at?: string
          details?: NonNullable<Json>
          filename?: string
          found_at?: string
          found_by_agent?: string | null
          id?: string
          relative_path?: string
          review_notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          scan_session_id?: string | null
          severity?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "hygiene_findings_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      invitations: {
        Row: {
          accepted_at: string | null
          apps: Database["public"]["Enums"]["app_name"][]
          created_at: string
          email: string
          id: string
          invited_by: string | null
          role: Database["public"]["Enums"]["app_role"] | null
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          apps?: Database["public"]["Enums"]["app_name"][]
          created_at?: string
          email: string
          id?: string
          invited_by?: string | null
          role?: Database["public"]["Enums"]["app_role"] | null
        }
        Update: {
          accepted_at?: string | null
          apps?: Database["public"]["Enums"]["app_name"][]
          created_at?: string
          email?: string
          id?: string
          invited_by?: string | null
          role?: Database["public"]["Enums"]["app_role"] | null
        }
        Relationships: []
      }
      known_designer_first_name: {
        Row: {
          first_name: string
        }
        ComputedFields: never
        Insert: {
          first_name: string
        }
        Update: {
          first_name?: string
        }
        Relationships: []
      }
      order_list_user_views: {
        Row: {
          column_state: NonNullable<Json>
          created_at: string
          filter_model: NonNullable<Json>
          id: string
          sort_model: NonNullable<Json>
          updated_at: string
          user_id: string
          view_name: string
        }
        ComputedFields: never
        Insert: {
          column_state?: NonNullable<Json>
          created_at?: string
          filter_model?: NonNullable<Json>
          id?: string
          sort_model?: NonNullable<Json>
          updated_at?: string
          user_id?: string
          view_name?: string
        }
        Update: {
          column_state?: NonNullable<Json>
          created_at?: string
          filter_model?: NonNullable<Json>
          id?: string
          sort_model?: NonNullable<Json>
          updated_at?: string
          user_id?: string
          view_name?: string
        }
        Relationships: []
      }
      pdf_text_samples: {
        Row: {
          asset_id: string | null
          char_count: number
          declared_style_guide_key: string | null
          declared_style_guide_label: string | null
          extracted_fields: Json | null
          extracted_text: string | null
          extraction_error: string | null
          extraction_method: string
          filename: string
          id: string
          indra_rescan_at: string | null
          indra_rescan_error: string | null
          indra_rescan_outcome: string | null
          ocr_engine: string | null
          page_count: number | null
          relative_path: string
          sampled_at: string
          thumbnail_url: string | null
        }
        ComputedFields: never
        Insert: {
          asset_id?: string | null
          char_count?: number
          declared_style_guide_key?: string | null
          declared_style_guide_label?: string | null
          extracted_fields?: Json | null
          extracted_text?: string | null
          extraction_error?: string | null
          extraction_method: string
          filename: string
          id?: string
          indra_rescan_at?: string | null
          indra_rescan_error?: string | null
          indra_rescan_outcome?: string | null
          ocr_engine?: string | null
          page_count?: number | null
          relative_path: string
          sampled_at?: string
          thumbnail_url?: string | null
        }
        Update: {
          asset_id?: string | null
          char_count?: number
          declared_style_guide_key?: string | null
          declared_style_guide_label?: string | null
          extracted_fields?: Json | null
          extracted_text?: string | null
          extraction_error?: string | null
          extraction_method?: string
          filename?: string
          id?: string
          indra_rescan_at?: string | null
          indra_rescan_error?: string | null
          indra_rescan_outcome?: string | null
          ocr_engine?: string | null
          page_count?: number | null
          relative_path?: string
          sampled_at?: string
          thumbnail_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pdf_text_samples_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: true
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      pdf_text_samples_backup: {
        Row: {
          asset_id: string
          backed_up_at: string
          char_count: number | null
          extracted_text: string | null
          extraction_error: string | null
          extraction_method: string | null
          filename: string | null
          page_count: number | null
          relative_path: string | null
          sampled_at: string | null
          thumbnail_url: string | null
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          backed_up_at?: string
          char_count?: number | null
          extracted_text?: string | null
          extraction_error?: string | null
          extraction_method?: string | null
          filename?: string | null
          page_count?: number | null
          relative_path?: string | null
          sampled_at?: string | null
          thumbnail_url?: string | null
        }
        Update: {
          asset_id?: string
          backed_up_at?: string
          char_count?: number | null
          extracted_text?: string | null
          extraction_error?: string | null
          extraction_method?: string | null
          filename?: string | null
          page_count?: number | null
          relative_path?: string | null
          sampled_at?: string | null
          thumbnail_url?: string | null
        }
        Relationships: []
      }
      popdam_item_state: {
        Row: {
          created_at: string
          created_by: string
          dismissed: boolean
          division_code: string
          item_id: string
          source_id: string
          source_system: string
          updated_at: string
          updated_by: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          dismissed?: boolean
          division_code: string
          item_id: string
          source_id: string
          source_system: string
          updated_at?: string
          updated_by: string
        }
        Update: {
          created_at?: string
          created_by?: string
          dismissed?: boolean
          division_code?: string
          item_id?: string
          source_id?: string
          source_system?: string
          updated_at?: string
          updated_by?: string
        }
        Relationships: []
      }
      processing_queue: {
        Row: {
          agent_id: string | null
          asset_id: string
          claimed_at: string | null
          completed_at: string | null
          created_at: string
          error_message: string | null
          id: string
          job_type: string
          status: Database["public"]["Enums"]["queue_status"] | null
        }
        ComputedFields: never
        Insert: {
          agent_id?: string | null
          asset_id: string
          claimed_at?: string | null
          completed_at?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          job_type: string
          status?: Database["public"]["Enums"]["queue_status"] | null
        }
        Update: {
          agent_id?: string | null
          asset_id?: string
          claimed_at?: string | null
          completed_at?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          job_type?: string
          status?: Database["public"]["Enums"]["queue_status"] | null
        }
        Relationships: [
          {
            foreignKeyName: "processing_queue_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      product_categories: {
        Row: {
          created_at: string
          external_id: string | null
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          external_id?: string | null
          id?: string
          name: string
        }
        Update: {
          created_at?: string
          external_id?: string | null
          id?: string
          name?: string
        }
        Relationships: []
      }
      product_category_predictions: {
        Row: {
          ai_model: string | null
          ai_prompt_version: string | null
          classification_source: string
          confidence: number
          created_at: string
          erp_item_id: string | null
          external_id: string
          id: string
          input_context: Json | null
          item_identity_status: string
          plm_item_id: string | null
          predicted_category: string
          rationale: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          ai_model?: string | null
          ai_prompt_version?: string | null
          classification_source?: string
          confidence: number
          created_at?: string
          erp_item_id?: string | null
          external_id: string
          id?: string
          input_context?: Json | null
          item_identity_status?: string
          plm_item_id?: string | null
          predicted_category: string
          rationale?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Update: {
          ai_model?: string | null
          ai_prompt_version?: string | null
          classification_source?: string
          confidence?: number
          created_at?: string
          erp_item_id?: string | null
          external_id?: string
          id?: string
          input_context?: Json | null
          item_identity_status?: string
          plm_item_id?: string | null
          predicted_category?: string
          rationale?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Relationships: []
      }
      product_subtypes: {
        Row: {
          created_at: string
          external_id: string | null
          id: string
          name: string
          type_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          external_id?: string | null
          id?: string
          name: string
          type_id: string
        }
        Update: {
          created_at?: string
          external_id?: string | null
          id?: string
          name?: string
          type_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_subtypes_type_id_fkey"
            columns: ["type_id"]
            isOneToOne: false
            referencedRelation: "product_types"
            referencedColumns: ["id"]
          },
        ]
      }
      product_types: {
        Row: {
          category_id: string
          created_at: string
          external_id: string | null
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          category_id: string
          created_at?: string
          external_id?: string | null
          id?: string
          name: string
        }
        Update: {
          category_id?: string
          created_at?: string
          external_id?: string | null
          id?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_types_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "product_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          email: string | null
          full_name: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      render_queue: {
        Row: {
          asset_id: string
          attempts: number
          claimed_at: string | null
          claimed_by: string | null
          completed_at: string | null
          created_at: string
          error_message: string | null
          id: string
          lease_expires_at: string | null
          status: Database["public"]["Enums"]["queue_status"] | null
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          attempts?: number
          claimed_at?: string | null
          claimed_by?: string | null
          completed_at?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          lease_expires_at?: string | null
          status?: Database["public"]["Enums"]["queue_status"] | null
        }
        Update: {
          asset_id?: string
          attempts?: number
          claimed_at?: string | null
          claimed_by?: string | null
          completed_at?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          lease_expires_at?: string | null
          status?: Database["public"]["Enums"]["queue_status"] | null
        }
        Relationships: [
          {
            foreignKeyName: "render_queue_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      scanner_ai_ignores: {
        Row: {
          created_at: string | null
          id: string
          reason: string
          relative_path: string
          snoozed_until: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          reason: string
          relative_path: string
          snoozed_until?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          reason?: string
          relative_path?: string
          snoozed_until?: string | null
        }
        Relationships: []
      }
      sku_files_used: {
        Row: {
          created_at: string
          file_name: string
          id: string
          last_match_attempt_at: string | null
          match_attempts: number
          match_best_score: number | null
          sku: string
          source: string | null
          style_guide_file_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          file_name: string
          id?: string
          last_match_attempt_at?: string | null
          match_attempts?: number
          match_best_score?: number | null
          sku: string
          source?: string | null
          style_guide_file_id?: string | null
        }
        Update: {
          created_at?: string
          file_name?: string
          id?: string
          last_match_attempt_at?: string | null
          match_attempts?: number
          match_best_score?: number | null
          sku?: string
          source?: string | null
          style_guide_file_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sku_files_used_style_guide_file_id_fkey"
            columns: ["style_guide_file_id"]
            isOneToOne: false
            referencedRelation: "style_guide_files"
            referencedColumns: ["id"]
          },
        ]
      }
      sku_style_guide_links: {
        Row: {
          core_style_guide_id: string | null
          created_at: string
          file_name: string | null
          first_seen_at: string
          id: string
          last_seen_at: string
          match_confidence: number
          match_method: string
          matched_asset_count: number
          sku: string
          source_style_guide_key: string
          source_system: string
          style_guide_label: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          core_style_guide_id?: string | null
          created_at?: string
          file_name?: string | null
          first_seen_at?: string
          id?: string
          last_seen_at?: string
          match_confidence?: number
          match_method: string
          matched_asset_count?: number
          sku: string
          source_style_guide_key: string
          source_system: string
          style_guide_label: string
          updated_at?: string
        }
        Update: {
          core_style_guide_id?: string | null
          created_at?: string
          file_name?: string | null
          first_seen_at?: string
          id?: string
          last_seen_at?: string
          match_confidence?: number
          match_method?: string
          matched_asset_count?: number
          sku?: string
          source_style_guide_key?: string
          source_system?: string
          style_guide_label?: string
          updated_at?: string
        }
        Relationships: []
      }
      sku_style_guide_resolver_progress: {
        Row: {
          active_link_ids: string[]
          input_hash: string
          output_hash: string
          portal_hash: string
          resolved_at: string
          sku: string
        }
        ComputedFields: never
        Insert: {
          active_link_ids?: string[]
          input_hash: string
          output_hash: string
          portal_hash: string
          resolved_at: string
          sku: string
        }
        Update: {
          active_link_ids?: string[]
          input_hash?: string
          output_hash?: string
          portal_hash?: string
          resolved_at?: string
          sku?: string
        }
        Relationships: []
      }
      style_group_tags: {
        Row: {
          category: string
          confidence: number | null
          created_at: string
          created_by: string | null
          evidence: NonNullable<Json>
          id: string
          model: string | null
          rejected_at: string | null
          rejected_by: string | null
          source: string
          status: string
          style_group_id: string
          tag: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category: string
          confidence?: number | null
          created_at?: string
          created_by?: string | null
          evidence?: NonNullable<Json>
          id?: string
          model?: string | null
          rejected_at?: string | null
          rejected_by?: string | null
          source?: string
          status?: string
          style_group_id: string
          tag: string
          updated_at?: string
        }
        Update: {
          category?: string
          confidence?: number | null
          created_at?: string
          created_by?: string | null
          evidence?: NonNullable<Json>
          id?: string
          model?: string | null
          rejected_at?: string | null
          rejected_by?: string | null
          source?: string
          status?: string
          style_group_id?: string
          tag?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "style_group_tags_style_group_id_fkey"
            columns: ["style_group_id"]
            isOneToOne: false
            referencedRelation: "style_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      style_groups: {
        Row: {
          asset_count: number | null
          chosen_cover_asset_id: string | null
          cover_description: string | null
          created_at: string | null
          customer: string | null
          customer_id: string | null
          designer_conflict: boolean
          designer_name: string | null
          division_code: string | null
          division_name: string | null
          folder_path: string
          freelancer_name: string | null
          group_ai_description: string | null
          group_ai_description_model: string | null
          group_ai_description_source: string | null
          group_ai_evidence_asset_ids: string[]
          group_ai_tagged_at: string | null
          id: string
          is_licensed: boolean | null
          item_description: string | null
          item_description_source: string | null
          item_short_description: string | null
          item_short_description_at: string | null
          item_short_description_input: string | null
          item_short_description_model: string | null
          item_short_description_source: string | null
          latest_file_date: string | null
          licensor_code: string | null
          licensor_id: string | null
          licensor_name: string | null
          mg01_code: string | null
          mg01_name: string | null
          mg02_code: string | null
          mg02_name: string | null
          mg03_code: string | null
          mg03_name: string | null
          primary_asset_id: string | null
          primary_asset_type: string | null
          primary_thumbnail_error: string | null
          primary_thumbnail_url: string | null
          product_category: string | null
          program: string | null
          property_code: string | null
          property_id: string | null
          property_name: string | null
          rich_metadata: Json | null
          rich_metadata_source: string | null
          rich_metadata_updated_at: string | null
          size_code: string | null
          size_name: string | null
          sku: string
          stage: string | null
          style_group_changed_at: string
          technical_designer_name: string | null
          updated_at: string | null
          workflow_status: Database["public"]["Enums"]["workflow_status"] | null
        }
        ComputedFields: never
        Insert: {
          asset_count?: number | null
          chosen_cover_asset_id?: string | null
          cover_description?: string | null
          created_at?: string | null
          customer?: string | null
          customer_id?: string | null
          designer_conflict?: boolean
          designer_name?: string | null
          division_code?: string | null
          division_name?: string | null
          folder_path: string
          freelancer_name?: string | null
          group_ai_description?: string | null
          group_ai_description_model?: string | null
          group_ai_description_source?: string | null
          group_ai_evidence_asset_ids?: string[]
          group_ai_tagged_at?: string | null
          id?: string
          is_licensed?: boolean | null
          item_description?: string | null
          item_description_source?: string | null
          item_short_description?: string | null
          item_short_description_at?: string | null
          item_short_description_input?: string | null
          item_short_description_model?: string | null
          item_short_description_source?: string | null
          latest_file_date?: string | null
          licensor_code?: string | null
          licensor_id?: string | null
          licensor_name?: string | null
          mg01_code?: string | null
          mg01_name?: string | null
          mg02_code?: string | null
          mg02_name?: string | null
          mg03_code?: string | null
          mg03_name?: string | null
          primary_asset_id?: string | null
          primary_asset_type?: string | null
          primary_thumbnail_error?: string | null
          primary_thumbnail_url?: string | null
          product_category?: string | null
          program?: string | null
          property_code?: string | null
          property_id?: string | null
          property_name?: string | null
          rich_metadata?: Json | null
          rich_metadata_source?: string | null
          rich_metadata_updated_at?: string | null
          size_code?: string | null
          size_name?: string | null
          sku: string
          stage?: string | null
          style_group_changed_at?: string
          technical_designer_name?: string | null
          updated_at?: string | null
          workflow_status?:
            | Database["public"]["Enums"]["workflow_status"]
            | null
        }
        Update: {
          asset_count?: number | null
          chosen_cover_asset_id?: string | null
          cover_description?: string | null
          created_at?: string | null
          customer?: string | null
          customer_id?: string | null
          designer_conflict?: boolean
          designer_name?: string | null
          division_code?: string | null
          division_name?: string | null
          folder_path?: string
          freelancer_name?: string | null
          group_ai_description?: string | null
          group_ai_description_model?: string | null
          group_ai_description_source?: string | null
          group_ai_evidence_asset_ids?: string[]
          group_ai_tagged_at?: string | null
          id?: string
          is_licensed?: boolean | null
          item_description?: string | null
          item_description_source?: string | null
          item_short_description?: string | null
          item_short_description_at?: string | null
          item_short_description_input?: string | null
          item_short_description_model?: string | null
          item_short_description_source?: string | null
          latest_file_date?: string | null
          licensor_code?: string | null
          licensor_id?: string | null
          licensor_name?: string | null
          mg01_code?: string | null
          mg01_name?: string | null
          mg02_code?: string | null
          mg02_name?: string | null
          mg03_code?: string | null
          mg03_name?: string | null
          primary_asset_id?: string | null
          primary_asset_type?: string | null
          primary_thumbnail_error?: string | null
          primary_thumbnail_url?: string | null
          product_category?: string | null
          program?: string | null
          property_code?: string | null
          property_id?: string | null
          property_name?: string | null
          rich_metadata?: Json | null
          rich_metadata_source?: string | null
          rich_metadata_updated_at?: string | null
          size_code?: string | null
          size_name?: string | null
          sku?: string
          stage?: string | null
          style_group_changed_at?: string
          technical_designer_name?: string | null
          updated_at?: string | null
          workflow_status?:
            | Database["public"]["Enums"]["workflow_status"]
            | null
        }
        Relationships: [
          {
            foreignKeyName: "style_groups_chosen_cover_asset_id_fkey"
            columns: ["chosen_cover_asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "style_groups_primary_asset_id_fkey"
            columns: ["primary_asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      style_guide_crawl_runs: {
        Row: {
          accepted_for_reconcile: boolean
          active_before_reconcile: number | null
          agent_id: string | null
          attention_reason: string | null
          completed_at: string | null
          created_at: string
          error_message: string | null
          files_deactivated: number
          files_found: number | null
          files_reactivated: number
          files_upserted: number
          guard_reason: string | null
          guard_state: string | null
          id: string
          inaccessible_roots: string[] | null
          ingest_completed_at: string | null
          lifecycle_state: string
          reconcile_batches: number
          reconcile_completed_at: string | null
          reconcile_job_error: string | null
          reconcile_requested_at: string | null
          reconcile_root_labels: string[] | null
          reconcile_started_at: string | null
          refresh_completed_at: string | null
          refresh_started_at: string | null
          roots_scanned: string[] | null
          search_documents_synced: number
          stale_candidates_at_start: number | null
          stale_remaining: number | null
          started_at: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          accepted_for_reconcile?: boolean
          active_before_reconcile?: number | null
          agent_id?: string | null
          attention_reason?: string | null
          completed_at?: string | null
          created_at?: string
          error_message?: string | null
          files_deactivated?: number
          files_found?: number | null
          files_reactivated?: number
          files_upserted?: number
          guard_reason?: string | null
          guard_state?: string | null
          id?: string
          inaccessible_roots?: string[] | null
          ingest_completed_at?: string | null
          lifecycle_state?: string
          reconcile_batches?: number
          reconcile_completed_at?: string | null
          reconcile_job_error?: string | null
          reconcile_requested_at?: string | null
          reconcile_root_labels?: string[] | null
          reconcile_started_at?: string | null
          refresh_completed_at?: string | null
          refresh_started_at?: string | null
          roots_scanned?: string[] | null
          search_documents_synced?: number
          stale_candidates_at_start?: number | null
          stale_remaining?: number | null
          started_at?: string | null
          status?: string
        }
        Update: {
          accepted_for_reconcile?: boolean
          active_before_reconcile?: number | null
          agent_id?: string | null
          attention_reason?: string | null
          completed_at?: string | null
          created_at?: string
          error_message?: string | null
          files_deactivated?: number
          files_found?: number | null
          files_reactivated?: number
          files_upserted?: number
          guard_reason?: string | null
          guard_state?: string | null
          id?: string
          inaccessible_roots?: string[] | null
          ingest_completed_at?: string | null
          lifecycle_state?: string
          reconcile_batches?: number
          reconcile_completed_at?: string | null
          reconcile_job_error?: string | null
          reconcile_requested_at?: string | null
          reconcile_root_labels?: string[] | null
          reconcile_started_at?: string | null
          refresh_completed_at?: string | null
          refresh_started_at?: string | null
          roots_scanned?: string[] | null
          search_documents_synced?: number
          stale_candidates_at_start?: number | null
          stale_remaining?: number | null
          started_at?: string | null
          status?: string
        }
        Relationships: []
      }
      style_guide_file_crawl_seen: {
        Row: {
          crawl_run_id: string | null
          last_seen_at: string
          root_label: string
          style_guide_file_id: string
        }
        ComputedFields: never
        Insert: {
          crawl_run_id?: string | null
          last_seen_at?: string
          root_label: string
          style_guide_file_id: string
        }
        Update: {
          crawl_run_id?: string | null
          last_seen_at?: string
          root_label?: string
          style_guide_file_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "style_guide_file_crawl_seen_style_guide_file_id_fkey"
            columns: ["style_guide_file_id"]
            isOneToOne: true
            referencedRelation: "style_guide_files"
            referencedColumns: ["id"]
          },
        ]
      }
      style_guide_file_preview_state: {
        Row: {
          has_error: boolean
          has_preview: boolean
          is_active: boolean
          style_guide_file_id: string
        }
        ComputedFields: never
        Insert: {
          has_error: boolean
          has_preview: boolean
          is_active: boolean
          style_guide_file_id: string
        }
        Update: {
          has_error?: boolean
          has_preview?: boolean
          is_active?: boolean
          style_guide_file_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "style_guide_file_preview_state_style_guide_file_id_fkey"
            columns: ["style_guide_file_id"]
            isOneToOne: true
            referencedRelation: "style_guide_files"
            referencedColumns: ["id"]
          },
        ]
      }
      style_guide_file_tags: {
        Row: {
          confidence: number
          confirmed_at: string | null
          confirmed_by: string | null
          created_at: string
          created_by: string | null
          evidence: NonNullable<Json>
          facet: string
          id: string
          inherited: boolean
          rule_version: string
          source: string
          source_file_id: string | null
          status: string
          style_guide_file_id: string
          tag_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          confidence?: number
          confirmed_at?: string | null
          confirmed_by?: string | null
          created_at?: string
          created_by?: string | null
          evidence?: NonNullable<Json>
          facet?: string
          id?: string
          inherited?: boolean
          rule_version?: string
          source: string
          source_file_id?: string | null
          status?: string
          style_guide_file_id: string
          tag_id: string
          updated_at?: string
        }
        Update: {
          confidence?: number
          confirmed_at?: string | null
          confirmed_by?: string | null
          created_at?: string
          created_by?: string | null
          evidence?: NonNullable<Json>
          facet?: string
          id?: string
          inherited?: boolean
          rule_version?: string
          source?: string
          source_file_id?: string | null
          status?: string
          style_guide_file_id?: string
          tag_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "style_guide_file_tags_source_file_id_fkey"
            columns: ["source_file_id"]
            isOneToOne: false
            referencedRelation: "style_guide_files"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "style_guide_file_tags_style_guide_file_id_fkey"
            columns: ["style_guide_file_id"]
            isOneToOne: false
            referencedRelation: "style_guide_files"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "style_guide_file_tags_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "style_guide_file_tags_display"
            referencedColumns: ["tag_id"]
          },
          {
            foreignKeyName: "style_guide_file_tags_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "style_guide_tags"
            referencedColumns: ["id"]
          },
        ]
      }
      style_guide_files: {
        Row: {
          basename_no_ext: string
          crawl_run_id: string | null
          created_at: string
          directory_path: string
          file_extension: string | null
          filename: string
          has_talent_likeness: boolean | null
          id: string
          is_active: boolean
          last_seen_at: string
          licensor_name: string | null
          modified_at: string | null
          normalized_name: string
          normalized_style_guide_folder: string | null
          property_folder: string | null
          relative_path: string
          root_label: string
          size_bytes: number | null
          style_guide_folder: string | null
          tag_names: string[]
          tag_search_text: string
          thumbnail_error: string | null
          thumbnail_url: string | null
        }
        ComputedFields: never
        Insert: {
          basename_no_ext: string
          crawl_run_id?: string | null
          created_at?: string
          directory_path: string
          file_extension?: string | null
          filename: string
          has_talent_likeness?: boolean | null
          id?: string
          is_active?: boolean
          last_seen_at?: string
          licensor_name?: never
          modified_at?: string | null
          normalized_name: string
          normalized_style_guide_folder?: string | null
          property_folder?: string | null
          relative_path: string
          root_label: string
          size_bytes?: number | null
          style_guide_folder?: string | null
          tag_names?: string[]
          tag_search_text?: string
          thumbnail_error?: string | null
          thumbnail_url?: string | null
        }
        Update: {
          basename_no_ext?: string
          crawl_run_id?: string | null
          created_at?: string
          directory_path?: string
          file_extension?: string | null
          filename?: string
          has_talent_likeness?: boolean | null
          id?: string
          is_active?: boolean
          last_seen_at?: string
          licensor_name?: never
          modified_at?: string | null
          normalized_name?: string
          normalized_style_guide_folder?: string | null
          property_folder?: string | null
          relative_path?: string
          root_label?: string
          size_bytes?: number | null
          style_guide_folder?: string | null
          tag_names?: string[]
          tag_search_text?: string
          thumbnail_error?: string | null
          thumbnail_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "style_guide_files_crawl_run_id_fkey"
            columns: ["crawl_run_id"]
            isOneToOne: false
            referencedRelation: "style_guide_crawl_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      style_guide_pdf_text: {
        Row: {
          attempts: number
          claim_expires_at: string | null
          claimed_at: string | null
          claimed_by: string | null
          content_identity: string
          created_at: string
          error_message: string | null
          extracted_at: string | null
          extracted_text: string | null
          extraction_method: string | null
          page_count: number | null
          status: string
          style_guide_file_id: string
          terminal_reason: string | null
          text_length: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          claim_expires_at?: string | null
          claimed_at?: string | null
          claimed_by?: string | null
          content_identity: string
          created_at?: string
          error_message?: string | null
          extracted_at?: string | null
          extracted_text?: string | null
          extraction_method?: string | null
          page_count?: number | null
          status?: string
          style_guide_file_id: string
          terminal_reason?: string | null
          text_length?: never
          updated_at?: string
        }
        Update: {
          attempts?: number
          claim_expires_at?: string | null
          claimed_at?: string | null
          claimed_by?: string | null
          content_identity?: string
          created_at?: string
          error_message?: string | null
          extracted_at?: string | null
          extracted_text?: string | null
          extraction_method?: string | null
          page_count?: number | null
          status?: string
          style_guide_file_id?: string
          terminal_reason?: string | null
          text_length?: never
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "style_guide_pdf_text_style_guide_file_id_fkey"
            columns: ["style_guide_file_id"]
            isOneToOne: true
            referencedRelation: "style_guide_files"
            referencedColumns: ["id"]
          },
        ]
      }
      style_guide_render_queue: {
        Row: {
          attempts: number
          claimed_at: string | null
          claimed_by: string | null
          completed_at: string | null
          created_at: string
          error_message: string | null
          id: string
          lease_expires_at: string | null
          status: Database["public"]["Enums"]["queue_status"]
          style_guide_file_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          claimed_at?: string | null
          claimed_by?: string | null
          completed_at?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          lease_expires_at?: string | null
          status?: Database["public"]["Enums"]["queue_status"]
          style_guide_file_id: string
        }
        Update: {
          attempts?: number
          claimed_at?: string | null
          claimed_by?: string | null
          completed_at?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          lease_expires_at?: string | null
          status?: Database["public"]["Enums"]["queue_status"]
          style_guide_file_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "style_guide_render_queue_style_guide_file_id_fkey"
            columns: ["style_guide_file_id"]
            isOneToOne: false
            referencedRelation: "style_guide_files"
            referencedColumns: ["id"]
          },
        ]
      }
      style_guide_search_documents: {
        Row: {
          content_sha256: string | null
          directory_path: string
          document_updated_at: string
          embedding: string | null
          embedding_attempts: number
          embedding_error: string | null
          embedding_error_category: string | null
          embedding_lease_expires_at: string | null
          embedding_lease_owner: string | null
          embedding_lease_token: string | null
          embedding_max_attempts: number
          embedding_model: string | null
          embedding_next_retry_at: string | null
          embedding_updated_at: string | null
          file_extension: string | null
          filename: string
          is_active: boolean
          licensor_name: string | null
          modified_at: string | null
          pdf_text_length: number
          pdf_text_status: string | null
          property_folder: string | null
          relative_path: string
          root_label: string
          search_vector: unknown
          size_bytes: number | null
          source_identity: string
          style_guide_file_id: string
          style_guide_folder: string | null
          style_guide_name: string
          tag_names: string[]
          thumbnail_url: string | null
        }
        ComputedFields: never
        Insert: {
          content_sha256?: string | null
          directory_path: string
          document_updated_at?: string
          embedding?: string | null
          embedding_attempts?: number
          embedding_error?: string | null
          embedding_error_category?: string | null
          embedding_lease_expires_at?: string | null
          embedding_lease_owner?: string | null
          embedding_lease_token?: string | null
          embedding_max_attempts?: number
          embedding_model?: string | null
          embedding_next_retry_at?: string | null
          embedding_updated_at?: string | null
          file_extension?: string | null
          filename: string
          is_active?: boolean
          licensor_name?: string | null
          modified_at?: string | null
          pdf_text_length?: number
          pdf_text_status?: string | null
          property_folder?: string | null
          relative_path: string
          root_label: string
          search_vector: unknown
          size_bytes?: number | null
          source_identity: string
          style_guide_file_id: string
          style_guide_folder?: string | null
          style_guide_name: string
          tag_names?: string[]
          thumbnail_url?: string | null
        }
        Update: {
          content_sha256?: string | null
          directory_path?: string
          document_updated_at?: string
          embedding?: string | null
          embedding_attempts?: number
          embedding_error?: string | null
          embedding_error_category?: string | null
          embedding_lease_expires_at?: string | null
          embedding_lease_owner?: string | null
          embedding_lease_token?: string | null
          embedding_max_attempts?: number
          embedding_model?: string | null
          embedding_next_retry_at?: string | null
          embedding_updated_at?: string | null
          file_extension?: string | null
          filename?: string
          is_active?: boolean
          licensor_name?: string | null
          modified_at?: string | null
          pdf_text_length?: number
          pdf_text_status?: string | null
          property_folder?: string | null
          relative_path?: string
          root_label?: string
          search_vector?: unknown
          size_bytes?: number | null
          source_identity?: string
          style_guide_file_id?: string
          style_guide_folder?: string | null
          style_guide_name?: string
          tag_names?: string[]
          thumbnail_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "style_guide_search_documents_style_guide_file_id_fkey"
            columns: ["style_guide_file_id"]
            isOneToOne: true
            referencedRelation: "style_guide_files"
            referencedColumns: ["id"]
          },
        ]
      }
      style_guide_search_embedding_jobs: {
        Row: {
          attempt_count: number
          claimed_by: string | null
          content_sha256: string
          error: string | null
          error_category: string | null
          lease_expires_at: string | null
          lease_token: string | null
          max_attempts: number
          next_retry_at: string | null
          style_guide_file_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempt_count?: number
          claimed_by?: string | null
          content_sha256: string
          error?: string | null
          error_category?: string | null
          lease_expires_at?: string | null
          lease_token?: string | null
          max_attempts?: number
          next_retry_at?: string | null
          style_guide_file_id: string
          updated_at?: string
        }
        Update: {
          attempt_count?: number
          claimed_by?: string | null
          content_sha256?: string
          error?: string | null
          error_category?: string | null
          lease_expires_at?: string | null
          lease_token?: string | null
          max_attempts?: number
          next_retry_at?: string | null
          style_guide_file_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "style_guide_search_embedding_jobs_style_guide_file_id_fkey"
            columns: ["style_guide_file_id"]
            isOneToOne: true
            referencedRelation: "style_guide_search_documents"
            referencedColumns: ["style_guide_file_id"]
          },
        ]
      }
      style_guide_search_sync_queue: {
        Row: {
          queued_at: string
          style_guide_file_id: string
        }
        ComputedFields: never
        Insert: {
          queued_at?: string
          style_guide_file_id: string
        }
        Update: {
          queued_at?: string
          style_guide_file_id?: string
        }
        Relationships: []
      }
      style_guide_tag_aliases: {
        Row: {
          alias: string
          created_at: string
          created_by: string
          id: string
          normalized_alias: string
          scope: Json | null
          tag_id: string
        }
        ComputedFields: never
        Insert: {
          alias: string
          created_at?: string
          created_by?: string
          id?: string
          normalized_alias: string
          scope?: Json | null
          tag_id: string
        }
        Update: {
          alias?: string
          created_at?: string
          created_by?: string
          id?: string
          normalized_alias?: string
          scope?: Json | null
          tag_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "style_guide_tag_aliases_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "style_guide_file_tags_display"
            referencedColumns: ["tag_id"]
          },
          {
            foreignKeyName: "style_guide_tag_aliases_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "style_guide_tags"
            referencedColumns: ["id"]
          },
        ]
      }
      style_guide_tagging_state: {
        Row: {
          accepted_count: number
          attempt_count: number
          candidate_count: number
          completed_at: string | null
          error_code: string | null
          error_detail: string | null
          input_fingerprint: string | null
          pipeline: string
          rule_version: string | null
          started_at: string | null
          status: string
          style_guide_file_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accepted_count?: number
          attempt_count?: number
          candidate_count?: number
          completed_at?: string | null
          error_code?: string | null
          error_detail?: string | null
          input_fingerprint?: string | null
          pipeline: string
          rule_version?: string | null
          started_at?: string | null
          status?: string
          style_guide_file_id: string
          updated_at?: string
        }
        Update: {
          accepted_count?: number
          attempt_count?: number
          candidate_count?: number
          completed_at?: string | null
          error_code?: string | null
          error_detail?: string | null
          input_fingerprint?: string | null
          pipeline?: string
          rule_version?: string | null
          started_at?: string | null
          status?: string
          style_guide_file_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "style_guide_tagging_state_style_guide_file_id_fkey"
            columns: ["style_guide_file_id"]
            isOneToOne: false
            referencedRelation: "style_guide_files"
            referencedColumns: ["id"]
          },
        ]
      }
      style_guide_tags: {
        Row: {
          created_at: string
          display_name: string
          facet: string
          id: string
          is_active: boolean
          is_system: boolean
          normalized_tag: string
          tag: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name: string
          facet?: string
          id?: string
          is_active?: boolean
          is_system?: boolean
          normalized_tag: string
          tag: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_name?: string
          facet?: string
          id?: string
          is_active?: boolean
          is_system?: boolean
          normalized_tag?: string
          tag?: string
          updated_at?: string
        }
        Relationships: []
      }
      style_tracker_audit_log: {
        Row: {
          changed_at: string
          changed_by: string | null
          column_letter: string | null
          event_type: string
          field_key: string | null
          id: string
          metadata: NonNullable<Json>
          new_value: Json | null
          old_value: Json | null
          source_row_number: number | null
          source_sheet: string | null
          style_tracker_row_id: string | null
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by?: string | null
          column_letter?: string | null
          event_type: string
          field_key?: string | null
          id?: string
          metadata?: NonNullable<Json>
          new_value?: Json | null
          old_value?: Json | null
          source_row_number?: number | null
          source_sheet?: string | null
          style_tracker_row_id?: string | null
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          column_letter?: string | null
          event_type?: string
          field_key?: string | null
          id?: string
          metadata?: NonNullable<Json>
          new_value?: Json | null
          old_value?: Json | null
          source_row_number?: number | null
          source_sheet?: string | null
          style_tracker_row_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "style_tracker_audit_log_style_tracker_row_id_fkey"
            columns: ["style_tracker_row_id"]
            isOneToOne: false
            referencedRelation: "style_tracker_rows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "style_tracker_audit_log_style_tracker_row_id_fkey"
            columns: ["style_tracker_row_id"]
            isOneToOne: false
            referencedRelation: "style_tracker_rows_with_bridge"
            referencedColumns: ["id"]
          },
        ]
      }
      style_tracker_rows: {
        Row: {
          commissioned: string | null
          concept_status: string | null
          created_at: string
          customer: string | null
          customer_id: string | null
          customer_sku: string | null
          default_vendor: string | null
          description: string | null
          designer: string | null
          discontinued: boolean | null
          group_id: string | null
          id: string
          imported_at: string
          license_status: string | null
          licensor: string | null
          notes: string | null
          pre_production_status: string | null
          production_status: string | null
          row_data: NonNullable<Json>
          royalty: string | null
          sku: string | null
          source_row_number: number | null
          source_sheet: string
          source_workbook_id: string
          staged_product_depth_id: string | null
          tracker_type: string
          upc: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          commissioned?: string | null
          concept_status?: string | null
          created_at?: string
          customer?: string | null
          customer_id?: string | null
          customer_sku?: string | null
          default_vendor?: string | null
          description?: string | null
          designer?: string | null
          discontinued?: boolean | null
          group_id?: string | null
          id?: string
          imported_at?: string
          license_status?: string | null
          licensor?: string | null
          notes?: string | null
          pre_production_status?: string | null
          production_status?: string | null
          row_data?: NonNullable<Json>
          royalty?: string | null
          sku?: string | null
          source_row_number?: number | null
          source_sheet: string
          source_workbook_id?: string
          staged_product_depth_id?: string | null
          tracker_type: string
          upc?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          commissioned?: string | null
          concept_status?: string | null
          created_at?: string
          customer?: string | null
          customer_id?: string | null
          customer_sku?: string | null
          default_vendor?: string | null
          description?: string | null
          designer?: string | null
          discontinued?: boolean | null
          group_id?: string | null
          id?: string
          imported_at?: string
          license_status?: string | null
          licensor?: string | null
          notes?: string | null
          pre_production_status?: string | null
          production_status?: string | null
          row_data?: NonNullable<Json>
          royalty?: string | null
          sku?: string | null
          source_row_number?: number | null
          source_sheet?: string
          source_workbook_id?: string
          staged_product_depth_id?: string | null
          tracker_type?: string
          upc?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      style_tracker_user_views: {
        Row: {
          column_state: NonNullable<Json>
          created_at: string
          filter_model: NonNullable<Json>
          id: string
          source_sheet: string
          updated_at: string
          user_id: string
          view_name: string
        }
        ComputedFields: never
        Insert: {
          column_state?: NonNullable<Json>
          created_at?: string
          filter_model?: NonNullable<Json>
          id?: string
          source_sheet: string
          updated_at?: string
          user_id: string
          view_name?: string
        }
        Update: {
          column_state?: NonNullable<Json>
          created_at?: string
          filter_model?: NonNullable<Json>
          id?: string
          source_sheet?: string
          updated_at?: string
          user_id?: string
          view_name?: string
        }
        Relationships: []
      }
      tiff_optimization_queue: {
        Row: {
          claimed_at: string | null
          claimed_by: string | null
          compression_type: string | null
          created_at: string
          error_message: string | null
          file_created_at: string | null
          file_modified_at: string
          file_size: number
          filename: string
          id: string
          mode: string | null
          new_file_created_at: string | null
          new_file_modified_at: string | null
          new_file_size: number | null
          new_filename: string | null
          original_backed_up: boolean | null
          original_deleted: boolean | null
          processed_at: string | null
          relative_path: string
          scan_session_id: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string | null
          claimed_by?: string | null
          compression_type?: string | null
          created_at?: string
          error_message?: string | null
          file_created_at?: string | null
          file_modified_at: string
          file_size: number
          filename: string
          id?: string
          mode?: string | null
          new_file_created_at?: string | null
          new_file_modified_at?: string | null
          new_file_size?: number | null
          new_filename?: string | null
          original_backed_up?: boolean | null
          original_deleted?: boolean | null
          processed_at?: string | null
          relative_path: string
          scan_session_id?: string | null
          status?: string
        }
        Update: {
          claimed_at?: string | null
          claimed_by?: string | null
          compression_type?: string | null
          created_at?: string
          error_message?: string | null
          file_created_at?: string | null
          file_modified_at?: string
          file_size?: number
          filename?: string
          id?: string
          mode?: string | null
          new_file_created_at?: string | null
          new_file_modified_at?: string | null
          new_file_size?: number | null
          new_filename?: string | null
          original_backed_up?: boolean | null
          original_deleted?: boolean | null
          processed_at?: string | null
          relative_path?: string
          scan_session_id?: string | null
          status?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_roles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
    }
    Views: {
      sg_archive_usage: {
        Row: {
          active_files: number | null
          archive_candidate: boolean | null
          design_ref_count: number | null
          designs_using: number | null
          licensor_name: string | null
          most_recent_design_date: string | null
          newest_sg_file_date: string | null
          property_folder: string | null
          total_files: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      style_guide_file_groups: {
        Row: {
          directory_path: string | null
          file_count: number | null
          group_key: string | null
          latest_modified_at: string | null
          licensor_name: string | null
          property_folder: string | null
          root_label: string | null
          sample_thumbnail_url: string | null
          style_guide_folder: string | null
          style_guide_name: string | null
          total_size_bytes: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      style_guide_file_groups_snapshot: {
        Row: {
          directory_path: string | null
          file_count: number | null
          group_key: string | null
          latest_modified_at: string | null
          licensor_name: string | null
          property_folder: string | null
          root_label: string | null
          sample_thumbnail_url: string | null
          style_guide_folder: string | null
          style_guide_name: string | null
          total_size_bytes: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      style_guide_file_tags_display: {
        Row: {
          confidence: number | null
          confirmed: boolean | null
          display_name: string | null
          facet: string | null
          manual: boolean | null
          sources: Json | null
          style_guide_file_id: string | null
          tag: string | null
          tag_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "style_guide_file_tags_style_guide_file_id_fkey"
            columns: ["style_guide_file_id"]
            isOneToOne: false
            referencedRelation: "style_guide_files"
            referencedColumns: ["id"]
          },
        ]
      }
      style_guide_folders: {
        Row: {
          licensor_name: string | null
          property_folder: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      style_guide_folders_snapshot: {
        Row: {
          licensor_name: string | null
          property_folder: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      style_guide_library_default_guides: {
        Row: {
          entity_key: string | null
          group_id: string | null
          modified_at: string | null
          result: Json | null
          sort_name: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      style_guide_library_default_summary: {
        Row: {
          facets: Json | null
          result_mode: string | null
          total: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      style_tracker_audit_log_with_user: {
        Row: {
          changed_at: string | null
          changed_by: string | null
          changed_by_email: string | null
          changed_by_label: string | null
          column_letter: string | null
          event_type: string | null
          field_key: string | null
          id: string | null
          metadata: Json | null
          new_value: Json | null
          old_value: Json | null
          source_row_number: number | null
          source_sheet: string | null
          style_tracker_row_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "style_tracker_audit_log_style_tracker_row_id_fkey"
            columns: ["style_tracker_row_id"]
            isOneToOne: false
            referencedRelation: "style_tracker_rows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "style_tracker_audit_log_style_tracker_row_id_fkey"
            columns: ["style_tracker_row_id"]
            isOneToOne: false
            referencedRelation: "style_tracker_rows_with_bridge"
            referencedColumns: ["id"]
          },
        ]
      }
      style_tracker_rows_with_bridge: {
        Row: {
          bridge_id: string | null
          canonical_customer_name: string | null
          canonical_description: string | null
          canonical_designer_name: string | null
          canonical_factory_name: string | null
          canonical_licensor_name: string | null
          commissioned: string | null
          company_id: string | null
          concept_status: string | null
          core_licensor_id: string | null
          created_at: string | null
          creative_designer_id: string | null
          customer: string | null
          customer_id: string | null
          customer_sku: string | null
          default_vendor: string | null
          description: string | null
          designer: string | null
          discontinued: boolean | null
          erp_item_id: string | null
          erp_style_number: string | null
          factory_id: string | null
          group_id: string | null
          id: string | null
          imported_at: string | null
          last_matched_at: string | null
          license_status: string | null
          licensor: string | null
          match_confidence: string | null
          match_notes: Json | null
          match_status: string | null
          notes: string | null
          plm_item_id: string | null
          pre_production_status: string | null
          production_status: string | null
          public_licensor_id: string | null
          rfq_groups: Json | null
          row_data: Json | null
          royalty: string | null
          sku: string | null
          source_row_number: number | null
          source_sheet: string | null
          source_workbook_id: string | null
          style_group_id: string | null
          style_group_sku: string | null
          tracker_type: string | null
          upc: string | null
          updated_at: string | null
          updated_by: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      _reconcile_ambiguous_bulk_operation_core: {
        Args: {
          p_actor: string
          p_expected_revision: number
          p_op_key: string
          p_reason: string
        }
        Returns: Json
      }
      acknowledge_taxonomy_sync_alert: {
        Args: { p_acknowledgement: Json; p_alert_id: string }
        Returns: Json
      }
      activate_popsg_property_decision_batch: {
        Args: {
          p_evidence_batch_id: string
          p_evidence_batch_sha256: string
          p_expected_row_count: number
        }
        Returns: number
      }
      add_style_guide_manual_tag: {
        Args: { p_facet?: string; p_file_id: string; p_tag: string }
        Returns: {
          display_name: string
          facet: string
          tag: string
          tag_id: string
        }[]
      }
      add_style_tracker_rows: {
        Args: {
          p_count?: number
          p_source_sheet: string
          p_tracker_type: string
        }
        Returns: {
          commissioned: string | null
          concept_status: string | null
          created_at: string
          customer: string | null
          customer_id: string | null
          customer_sku: string | null
          default_vendor: string | null
          description: string | null
          designer: string | null
          discontinued: boolean | null
          group_id: string | null
          id: string
          imported_at: string
          license_status: string | null
          licensor: string | null
          notes: string | null
          pre_production_status: string | null
          production_status: string | null
          row_data: NonNullable<Json>
          royalty: string | null
          sku: string | null
          source_row_number: number | null
          source_sheet: string
          source_workbook_id: string
          staged_product_depth_id: string | null
          tracker_type: string
          upc: string | null
          updated_at: string
          updated_by: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "style_tracker_rows"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      admin_config_apply_counters: {
        Args: { p_increments?: Json; p_key: string; p_set?: Json }
        Returns: Json
      }
      advise_dam_search_query_indexes: {
        Args: { p_query: string }
        Returns: {
          errors: string[]
          index_statements: string[]
          startup_cost_after: Json
          startup_cost_before: Json
          total_cost_after: Json
          total_cost_before: Json
        }[]
      }
      agent_registrations_apply_metadata: {
        Args: {
          p_agent_id: string
          p_heartbeat_at?: string
          p_set?: Json
          p_unset?: string[]
        }
        Returns: Json
      }
      apply_erp_item_updates: { Args: { p_items: Json }; Returns: Json }
      apply_sheet_designers: {
        Args: { p_asset_id: string; p_creative: string; p_technical: string }
        Returns: Record<string, unknown>
      }
      approve_licensor_alias: {
        Args: {
          p_alias: string
          p_approval_evidence: string
          p_approved_by: string
        }
        Returns: string
      }
      assets_thumbnail_min_date: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      await_style_guide_matview_refresh: {
        Args: { p_run_id: string }
        Returns: {
          ready: boolean
          refreshed_at: string
        }[]
      }
      backfill_pdf_files_used: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      backfill_pdf_files_used_v2: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      backfill_pdf_sheet_designers: {
        Args: { p_after: string; p_limit?: number }
        Returns: Json
      }
      backfill_sku_style_guide_key_batch: {
        Args: { p_batch_size?: number }
        Returns: number
      }
      bulk_assign_style_groups: {
        Args: { p_assignments: Json }
        Returns: number
      }
      bulk_insert_pdf_text_samples: { Args: { p_rows: Json }; Returns: number }
      cancel_agent_request: {
        Args: { p_reason?: string; p_request_id: string }
        Returns: boolean
      }
      character_suggestion_queue: {
        Args: { p_limit?: number; p_since: string }
        Returns: {
          candidates: Json
          description: string
          image_url: string
          input_hash: string
          licensor_code: string
          property_id: string
          property_name: string
          sku: string
        }[]
      }
      check_taxonomy_sync_health: {
        Args: { p_max_success_age?: string; p_options?: Json }
        Returns: Json
      }
      claim_agent_requests: {
        Args: {
          p_agent_id: string
          p_kinds: string[]
          p_only_if_named?: string[]
        }
        Returns: {
          kind: string
          lease_ends_at: string
          payload: Json
          request_id: string
          tries: number
        }[]
      }
      claim_dam_search_embedding_documents: {
        Args: {
          p_lease_seconds?: number
          p_limit?: number
          p_worker_id?: string
        }
        Returns: {
          attempt: number
          content_sha256: string
          document_type: string
          entity_id: string
          lease_expires_at: string
          lease_token: string
          search_text: string
          thumbnail_url: string
        }[]
      }
      claim_dam_search_text_embedding_documents: {
        Args: {
          p_lease_seconds?: number
          p_limit?: number
          p_worker_id?: string
        }
        Returns: {
          attempt: number
          document_type: string
          entity_id: string
          input_sha256: string
          input_text: string
          lease_expires_at: string
          lease_token: string
          model: string
        }[]
      }
      claim_jobs: {
        Args: { p_agent_id: string; p_batch_size?: number }
        Returns: {
          agent_id: string | null
          asset_id: string
          claimed_at: string | null
          completed_at: string | null
          created_at: string
          error_message: string | null
          id: string
          job_type: string
          status: Database["public"]["Enums"]["queue_status"] | null
        }[]
        SetofOptions: {
          from: "*"
          to: "processing_queue"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_pdf_backfill_batch: {
        Args: { p_limit?: number }
        Returns: {
          filename: string
          id: string
          needs_thumbnail: boolean
          relative_path: string
        }[]
      }
      claim_pdf_rescan_batch: {
        Args: { p_limit?: number }
        Returns: {
          filename: string
          id: string
          needs_thumbnail: boolean
          relative_path: string
        }[]
      }
      claim_render_jobs: {
        Args: {
          p_agent_id: string
          p_batch_size?: number
          p_lease_minutes?: number
          p_max_attempts?: number
        }
        Returns: {
          asset_id: string
          attempts: number
          id: string
          lease_expires_at: string
        }[]
      }
      claim_sg_render_jobs: {
        Args: {
          p_agent_id: string
          p_batch_size?: number
          p_lease_minutes?: number
          p_max_attempts?: number
        }
        Returns: {
          attempts: number
          id: string
          lease_expires_at: string
          style_guide_file_id: string
        }[]
      }
      claim_sg_search_embedding_documents: {
        Args: {
          p_lease_seconds?: number
          p_limit?: number
          p_worker_id?: string
        }
        Returns: {
          attempt: number
          content_sha256: string
          lease_expires_at: string
          lease_token: string
          search_text: string
          style_guide_file_id: string
          thumbnail_url: string
        }[]
      }
      claim_style_guide_pdf_text: {
        Args: {
          p_batch_size?: number
          p_claim_ttl?: string
          p_max_attempts?: number
          p_worker_id: string
        }
        Returns: {
          attempts: number
          content_identity: string
          relative_path: string
          root_label: string
          style_guide_file_id: string
        }[]
      }
      claim_tiff_jobs: {
        Args: {
          p_agent_id: string
          p_batch_size?: number
          p_lease_minutes?: number
        }
        Returns: {
          file_created_at: string
          file_modified_at: string
          file_size: number
          filename: string
          id: string
          mode: string
          relative_path: string
        }[]
      }
      cleanup_mega_group_tags_batch:
        | { Args: Record<PropertyKey, never>; Returns: number }
        | {
            Args: {
              p_batch_size?: number
              p_cursor?: string
              p_min_group_size?: number
            }
            Returns: {
              characters_deleted: number
              done: boolean
              groups_processed: number
              metadata_cleared: number
              next_cursor: string
              tags_deleted: number
            }[]
          }
      clear_dam_buy_sheet_import: {
        Args: { p_apply?: boolean; p_import_id?: string }
        Returns: Json
      }
      clear_style_group_batch: {
        Args: { p_batch_size?: number; p_last_id?: string }
        Returns: {
          cleared_count: number
          has_more: boolean
          last_id: string
        }[]
      }
      commit_pdf_rescan_batch: { Args: { p_rows: Json }; Returns: Json }
      complete_style_guide_pdf_text: {
        Args: {
          p_content_identity: string
          p_error?: string
          p_page_count?: number
          p_style_guide_file_id: string
          p_text?: string
        }
        Returns: boolean
      }
      complete_style_guide_pdf_text_v2: {
        Args: {
          p_content_identity: string
          p_method?: string
          p_page_count?: number
          p_reason?: string
          p_status: string
          p_style_guide_file_id: string
          p_text?: string
        }
        Returns: boolean
      }
      count_pdf_backfill_remaining: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      count_pdf_rescan_remaining: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      count_style_guide_crawl_seen: {
        Args: { p_root_label: string; p_run_id: string }
        Returns: number
      }
      create_dam_order: {
        Args: { p_lines?: Json; p_order: Json }
        Returns: string
      }
      dam_asset_matches_filters: {
        Args: {
          p_art_source: Database["public"]["Enums"]["art_source"]
          p_asset_type: Database["public"]["Enums"]["asset_type"]
          p_content_type: string
          p_customer: string
          p_customer_id: string
          p_file_created_at: string
          p_file_type: Database["public"]["Enums"]["file_type"]
          p_filters: Json
          p_id: string
          p_is_deleted: boolean
          p_is_licensed: boolean
          p_licensor_id: string
          p_min_date: string
          p_modified_at: string
          p_product_category: string
          p_product_material: string[]
          p_program: string
          p_property_id: string
          p_relative_path: string
          p_sg_customer_id: string
          p_sg_licensor_id: string
          p_sg_property_id: string
          p_stage: string
          p_status: Database["public"]["Enums"]["asset_status"]
          p_style_group_id: string
          p_thumbnail_error: string
          p_thumbnail_url: string
          p_workflow_status: Database["public"]["Enums"]["workflow_status"]
        }
        Returns: boolean
      }
      dam_asset_path_candidates: {
        Args: { p_asset_id: string }
        Returns: string[]
      }
      dam_catalog_code_format_exists: {
        Args: { p_format: string }
        Returns: boolean
      }
      dam_default_visible_member: {
        Args: {
          p_asset_id: string
          p_document_type: string
          p_min_date: string
          p_style_group_id: string
        }
        Returns: boolean
      }
      dam_default_visible_member_count: {
        Args: {
          p_asset_id: string
          p_document_type: string
          p_min_date: string
          p_style_group_id: string
        }
        Returns: number
      }
      dam_lock_default_visible_owner: {
        Args: { p_document_type: string; p_entity_id: string }
        Returns: undefined
      }
      dam_refresh_default_visible_flag: {
        Args: { p_document_type: string; p_entity_id: string }
        Returns: undefined
      }
      dam_resolve_customer: { Args: { p_text: string }; Returns: string }
      dam_search_exact_names: {
        Args: { p_filters: Json; p_query: string }
        Returns: unknown
      }
      dam_search_filter_pretest_values: {
        Args: { p_filters: Json }
        Returns: Record<string, unknown>
      }
      dam_search_name_queries: { Args: { p_names: Json }; Returns: unknown[] }
      dam_search_named_scope:
        | { Args: { p_filters: Json }; Returns: Record<string, unknown> }
        | {
            Args: { p_filters: Json; p_need_asset_sets: boolean }
            Returns: Record<string, unknown>
          }
      dam_search_required_anchor: {
        Args: {
          p_document_types: string[]
          p_filters: Json
          p_query_embedding: string
        }
        Returns: number
      }
      dam_search_semantic_anchor: {
        Args: { p_document_types?: string[]; p_query_embedding: string }
        Returns: number
      }
      dam_search_semantic_anchor_named: {
        Args: {
          p_document_types?: string[]
          p_filters?: Json
          p_query_embedding: string
        }
        Returns: number
      }
      dam_search_semantic_anchor_scoped: {
        Args: {
          p_document_types?: string[]
          p_licensor_ids?: string[]
          p_query_embedding: string
        }
        Returns: number
      }
      dam_search_semantic_anchors: {
        Args: {
          p_document_types?: string[]
          p_first_embedding: string
          p_second_embedding?: string
        }
        Returns: {
          query_index: number
          score: number
        }[]
      }
      dam_search_tsv_en: { Args: { p_tsv: unknown }; Returns: unknown }
      dam_search_tsv_en_backfill: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      dam_search_uuid_list: { Args: { p_ids: Json }; Returns: string[] }
      dam_sweep_default_visible_flags: {
        Args: { p_limit?: number }
        Returns: number
      }
      delete_style_tracker_rows: {
        Args: { p_row_ids: string[] }
        Returns: {
          deleted_count: number
          skipped_count: number
        }[]
      }
      enqueue_agent_request: {
        Args: {
          p_kind: string
          p_payload?: Json
          p_requested_by?: string
          p_target_agent_id?: string
          p_target_agent_type?: string
        }
        Returns: {
          created: boolean
          request_id: string
        }[]
      }
      execute_readonly_query: { Args: { query_text: string }; Returns: Json }
      expand_dam_search_queries: {
        Args: { p_query: string }
        Returns: {
          query_text: string
        }[]
      }
      file_name_norm: { Args: { p_name: string }; Returns: string }
      filter_effective_assets: {
        Args: { p_filters?: Json }
        Returns: {
          ai_description: string | null
          ai_model: string | null
          ai_tagged_at: string | null
          art_source: Database["public"]["Enums"]["art_source"] | null
          artboards: number | null
          asset_type: Database["public"]["Enums"]["asset_type"] | null
          big_theme: string | null
          content_sha256: string | null
          content_type: string | null
          cover_description: string | null
          created_at: string
          customer: string | null
          customer_id: string | null
          design_ref: string | null
          design_style: string | null
          designer_name: string | null
          division_code: string | null
          division_name: string | null
          file_created_at: string | null
          file_missing_at: string | null
          file_size: number | null
          file_type: Database["public"]["Enums"]["file_type"]
          filename: string
          freelancer_name: string | null
          height: number | null
          hires_url: string | null
          id: string
          ingested_at: string | null
          is_deleted: boolean | null
          is_licensed: boolean | null
          last_scanned_at: string | null
          last_seen_at: string
          licensor_code: string | null
          licensor_id: string | null
          licensor_name: string | null
          little_theme: string | null
          mg01_code: string | null
          mg01_name: string | null
          mg02_code: string | null
          mg02_name: string | null
          mg03_code: string | null
          mg03_name: string | null
          modified_at: string
          nas_ino: number | null
          nas_volume: string | null
          pdf_page2_url: string | null
          primary_sort_tier: number
          product_category: string | null
          product_dimensions: string | null
          product_material: string[] | null
          product_subtype_id: string | null
          program: string | null
          property_code: string | null
          property_id: string | null
          property_name: string | null
          quick_hash: string
          quick_hash_version: number
          relative_path: string
          scene_description: string | null
          size_code: string | null
          size_name: string | null
          sku: string | null
          sku_sequence: string | null
          stage: string | null
          status: Database["public"]["Enums"]["asset_status"] | null
          style_group_changed_at: string
          style_group_id: string | null
          tags: string[]
          technical_designer_name: string | null
          thumbnail_error: string | null
          thumbnail_url: string | null
          updated_at: string | null
          width: number | null
          workflow_status: Database["public"]["Enums"]["workflow_status"] | null
        }[]
        SetofOptions: {
          from: "*"
          to: "assets"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      filter_effective_assets_unchecked_1703: {
        Args: { p_filters?: Json }
        Returns: {
          ai_description: string | null
          ai_model: string | null
          ai_tagged_at: string | null
          art_source: Database["public"]["Enums"]["art_source"] | null
          artboards: number | null
          asset_type: Database["public"]["Enums"]["asset_type"] | null
          big_theme: string | null
          content_sha256: string | null
          content_type: string | null
          cover_description: string | null
          created_at: string
          customer: string | null
          customer_id: string | null
          design_ref: string | null
          design_style: string | null
          designer_name: string | null
          division_code: string | null
          division_name: string | null
          file_created_at: string | null
          file_missing_at: string | null
          file_size: number | null
          file_type: Database["public"]["Enums"]["file_type"]
          filename: string
          freelancer_name: string | null
          height: number | null
          hires_url: string | null
          id: string
          ingested_at: string | null
          is_deleted: boolean | null
          is_licensed: boolean | null
          last_scanned_at: string | null
          last_seen_at: string
          licensor_code: string | null
          licensor_id: string | null
          licensor_name: string | null
          little_theme: string | null
          mg01_code: string | null
          mg01_name: string | null
          mg02_code: string | null
          mg02_name: string | null
          mg03_code: string | null
          mg03_name: string | null
          modified_at: string
          nas_ino: number | null
          nas_volume: string | null
          pdf_page2_url: string | null
          primary_sort_tier: number
          product_category: string | null
          product_dimensions: string | null
          product_material: string[] | null
          product_subtype_id: string | null
          program: string | null
          property_code: string | null
          property_id: string | null
          property_name: string | null
          quick_hash: string
          quick_hash_version: number
          relative_path: string
          scene_description: string | null
          size_code: string | null
          size_name: string | null
          sku: string | null
          sku_sequence: string | null
          stage: string | null
          status: Database["public"]["Enums"]["asset_status"] | null
          style_group_changed_at: string
          style_group_id: string | null
          tags: string[]
          technical_designer_name: string | null
          thumbnail_error: string | null
          thumbnail_url: string | null
          updated_at: string | null
          width: number | null
          workflow_status: Database["public"]["Enums"]["workflow_status"] | null
        }[]
        SetofOptions: {
          from: "*"
          to: "assets"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      find_ai_pdf_duplicates: {
        Args: Record<PropertyKey, never>
        Returns: {
          filename: string
          id: string
          relative_path: string
          style_group_id: string
          thumbnail_url: string
        }[]
      }
      find_dam_order_list_row: {
        Args: {
          p_filters?: Json
          p_occurrence?: number
          p_search: string
          p_sort?: Json
        }
        Returns: {
          match_count: number
          order_line_id: string
          row_index: number
        }[]
      }
      finish_agent_request: {
        Args: {
          p_agent_id: string
          p_error?: string
          p_request_id: string
          p_result?: Json
          p_status: string
        }
        Returns: string
      }
      finish_sku_style_guide_catchup: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      get_ai_sentinel_stats: { Args: Record<PropertyKey, never>; Returns: Json }
      get_ai_tag_candidates: {
        Args: {
          p_after_id?: string
          p_after_tier?: number
          p_group_ids?: string[]
          p_limit: number
          p_mode: string
        }
        Returns: {
          filename: string
          id: string
          primary_sort_tier: number
          relative_path: string
          style_group_id: string
          thumbnail_url: string
        }[]
      }
      get_dam_asset_taxonomy_counts: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_dam_customer_facets: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_dam_material_facets: {
        Args: Record<PropertyKey, never>
        Returns: {
          asset_count: number
          material: string
        }[]
      }
      get_dam_order_assortment_quantities: {
        Args: { p_line_ids: string[] }
        Returns: {
          assortment_sku_quantity: number
          order_line_id: string
          quantity_source: string
        }[]
      }
      get_dam_order_list_status_counts: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_dam_order_sales_order_dates: {
        Args: { p_line_ids: string[] }
        Returns: {
          order_line_id: string
          sales_order_date: string
        }[]
      }
      get_dam_order_tracking: {
        Args: {
          p_limit?: number
          p_offset?: number
          p_only_open?: boolean
          p_search?: string
        }
        Returns: unknown[]
        SetofOptions: {
          from: "*"
          to: "dam_order_tracking"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_dam_order_vendor_ids: {
        Args: { p_line_ids: string[] }
        Returns: {
          order_line_id: string
          vendor_code: string
        }[]
      }
      get_dam_search_embedding_status: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_dam_search_named_rows: { Args: { p_keys: string[] }; Returns: Json }
      get_dam_search_performance_stats: {
        Args: Record<PropertyKey, never>
        Returns: {
          calls: number
          max_exec_ms: number
          mean_exec_ms: number
          query: string
          rows: number
          shared_blks_hit: number
          shared_blks_read: number
          total_exec_ms: number
        }[]
      }
      get_dam_search_text_embedding_status: {
        Args: Record<PropertyKey, never>
        Returns: {
          current_model_documents: number
          embedded_documents: number
          errored_documents: number
          exhausted_documents: number
          last_embedded_at: string
          leased_documents: number
          model: string
          oldest_pending_enqueued_at: string
          pending_documents: number
          total_documents: number
        }[]
      }
      get_dam_style_group_asset_count: {
        Args: {
          p_fallback_terms?: string[]
          p_filters?: Json
          p_min_date?: string
          p_search_ids?: string[]
        }
        Returns: number
      }
      get_dam_style_tracker_license_status: {
        Args: { p_row_ids: string[] }
        Returns: {
          id: string
          license_status: string
        }[]
      }
      get_effective_asset_metadata: {
        Args: { p_asset_id: string }
        Returns: {
          category: string
          confidence: number
          created_by: string
          effective_licensor_id: string
          effective_property_id: string
          model: string
          scope: string
          source: string
          status: string
          style_group_id: string
          tag: string
        }[]
      }
      get_effective_filter_counts: { Args: { p_filters?: Json }; Returns: Json }
      get_effective_filter_counts_unchecked_1703: {
        Args: { p_filters?: Json }
        Returns: Json
      }
      get_filter_counts: { Args: { p_filters?: Json }; Returns: Json }
      get_filter_counts_unchecked_1703: {
        Args: { p_filters?: Json }
        Returns: Json
      }
      get_path_facets: { Args: { p_customer_id?: string }; Returns: Json }
      get_pdf_rich_extraction_hashes: {
        Args: { p_asset_ids: string[] }
        Returns: {
          asset_id: string
          extracted_at: string
          parse_error: string
          source_text_sha256: string
        }[]
      }
      get_render_z_nas_password: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      get_search_embedding_health: {
        Args: Record<PropertyKey, never>
        Returns: {
          corpus: string
          errored: number
          last_write: string
          minutes_since_last_write: number
          pending: number
          stale: boolean
        }[]
      }
      get_sg_nas_password: { Args: Record<PropertyKey, never>; Returns: string }
      get_sg_preview_stats: { Args: Record<PropertyKey, never>; Returns: Json }
      get_sg_render_queue_stats: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_sg_search_embedding_status: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_sku_human_description: { Args: { p_sku: string }; Returns: string }
      get_style_guide_deterministic_tag_batch: {
        Args: { p_after_id?: string; p_limit?: number; p_rebuild?: boolean }
        Returns: {
          directory_path: string
          file_extension: string
          filename: string
          id: string
          input_fingerprint: string
          licensor_name: string
          property_folder: string
          relative_path: string
          style_guide_folder: string
        }[]
      }
      get_style_guide_deterministic_tag_batch_v2: {
        Args: { p_after_id?: string; p_limit?: number; p_rebuild?: boolean }
        Returns: {
          directory_path: string
          file_extension: string
          filename: string
          id: string
          input_fingerprint: string
          licensor_name: string
          property_folder: string
          relative_path: string
          root_label: string
          style_guide_folder: string
        }[]
      }
      get_style_guide_tagging_stats: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_style_tracker_item_depth: {
        Args: { p_row_ids: string[] }
        Returns: {
          designflow_depth: string
          item_id_pk: number
          tracker_row_id: string
        }[]
      }
      has_app_access: {
        Args: {
          _app: Database["public"]["Enums"]["app_name"]
          _user_id: string
        }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      hts_rag_fold_text: { Args: { value: string }; Returns: string }
      hts_rag_tariff_subheadings: { Args: { tariffs: Json }; Returns: string[] }
      image_embed_enqueue_index: {
        Args: { p_asset_id: string }
        Returns: boolean
      }
      image_embed_enqueue_query:
        | { Args: { p_payload: string }; Returns: string }
        | { Args: { p_created_by: string; p_payload: string }; Returns: string }
      image_embed_query_status: { Args: { p_id: string }; Returns: Json }
      image_embed_stale_assets: {
        Args: { p_after_asset_id?: string; p_limit?: number }
        Returns: string[]
      }
      image_embed_status: { Args: Record<PropertyKey, never>; Returns: Json }
      import_dam_buy_sheet: {
        Args: {
          p_apply?: boolean
          p_customer_id: string
          p_file_name: string
          p_file_sha256: string
          p_lines: Json
          p_master_skus?: Json
          p_order_numbers?: Json
          p_raw_sheet: Json
        }
        Returns: Json
      }
      infer_path_attrs: { Args: { p_path: string }; Returns: Json }
      is_known_designer_value: { Args: { p_value: string }; Returns: boolean }
      is_plausible_source_file_name: {
        Args: { p_name: string }
        Returns: boolean
      }
      is_style_guide_source_pdf: {
        Args: { p_file_type: string; p_filename: string }
        Returns: boolean
      }
      link_dam_order_line: {
        Args: { p_item_id: string; p_line_id: string; p_match_status?: string }
        Returns: string
      }
      link_dam_order_lines_scoped: {
        Args: { p_line_ids: string[] }
        Returns: Json
      }
      list_licensor_aliases: {
        Args: Record<PropertyKey, never>
        Returns: {
          alias: string
          approval_evidence: string
          approval_status: string
          approved_at: string
          approved_by: string
          evidence_notes: string
          is_dormant: boolean
          licensor_code: string
          licensor_id: string
          licensor_name: string
          normalized_alias: string
          source_system: string
        }[]
      }
      mark_dam_search_embedding_error: {
        Args: {
          p_category?: string
          p_content_sha256: string
          p_document_type: string
          p_entity_id: string
          p_error: string
          p_lease_token: string
        }
        Returns: boolean
      }
      mark_dam_search_text_embedding_error: {
        Args: {
          p_category?: string
          p_document_type: string
          p_entity_id: string
          p_error: string
          p_input_sha256: string
          p_lease_token: string
        }
        Returns: boolean
      }
      mark_sg_search_embedding_error: {
        Args: {
          p_category?: string
          p_content_sha256: string
          p_error: string
          p_lease_token: string
          p_style_guide_file_id: string
        }
        Returns: boolean
      }
      normalize_for_sg_match: { Args: { p: string }; Returns: string }
      normalize_style_guide_tag: { Args: { p_value: string }; Returns: string }
      parse_pdf_declared_style_guide: {
        Args: { p_asset_id: string }
        Returns: number
      }
      parse_pdf_files_used: { Args: { p_asset_id: string }; Returns: number }
      parse_pdf_files_used_v2: { Args: { p_asset_id: string }; Returns: number }
      popdam_inspector_query: { Args: { query_text: string }; Returns: Json }
      popsg_file_official_properties: {
        Args: { p_file_ids: string[] }
        Returns: {
          property_name: string
          resolution_id: string
          source_system: string
          style_guide_file_id: string
        }[]
      }
      popsg_file_scrape_characters: {
        Args: { p_file_ids: string[] }
        Returns: {
          character_id: string
          style_guide_file_id: string
        }[]
      }
      popsg_rebuild_vision_tag_cache_batch: {
        Args: { p_after: string; p_limit: number }
        Returns: {
          documents_changed: number
          files_changed: number
          last_id: string
        }[]
      }
      popsg_stale_tag_rebuild_job: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      prepare_sku_style_guide_resolution: {
        Args: { p_full?: boolean }
        Returns: number
      }
      preview_stale_sg_files: {
        Args: { p_min_ratio?: number; p_root_label: string; p_run_id: string }
        Returns: {
          active_total: number
          guard_reason: string
          guard_state: string
          root_inaccessible: boolean
          root_label: string
          run_active_total: number
          run_files_found: number
          run_id: string
          safe_to_reconcile: boolean
          stale_candidates: number
        }[]
      }
      prewarm_style_guide_search: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      promote_coldlion_source_owned: {
        Args: { p_client_plan?: Json; p_expected: Json; p_is_drill?: boolean }
        Returns: {
          curated_name_changes: number
          linked_rows: number
          mode: string
          promotions: number
          protected_violations: number
          provenance_refreshes: number
          quarantined_rows: number
          source_rows: number
          sync_run_id: string
          unchanged_rows: number
        }[]
      }
      promote_property_alias_batch: {
        Args: {
          p_alias: string
          p_approved_by: string
          p_cross_app_certified: boolean
          p_evidence_batch_sha256: string
          p_evidence_notes?: string
          p_property_id: string
          p_source_system?: string
        }
        Returns: string
      }
      propagate_group_tags_batch: {
        Args: { p_batch_size?: number; p_cursor?: string }
        Returns: {
          done: boolean
          next_cursor: string
          propagated: number
          skipped: number
        }[]
      }
      propose_popsg_property_resolution: {
        Args: {
          p_disposition: string
          p_evidence_batch_id?: string
          p_evidence_batch_sha256?: string
          p_evidence_run_id?: string
          p_licensor_id: string
          p_occurrence_count?: number
          p_property_id?: string
          p_raw_observed_value: string
          p_review_notes?: string
        }
        Returns: string
      }
      purge_finished_single_tag_operations: {
        Args: { p_min_age?: string }
        Returns: number
      }
      queue_nightly_rebuild_style_groups: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      queue_sg_render_jobs_by_ids: {
        Args: { p_file_ids: string[] }
        Returns: number
      }
      rebuild_dam_search_documents: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      rebuild_style_groups_batch:
        | {
            Args: { p_batch_size?: number; p_last_asset_id?: string }
            Returns: {
              assets_assigned: number
              assets_ungrouped: number
              done: boolean
              groups_created: number
              next_cursor: string
            }[]
          }
        | {
            Args: {
              p_batch_size: number
              p_changed_since: string
              p_last_asset_id: string
            }
            Returns: {
              assets_assigned: number
              assets_ungrouped: number
              done: boolean
              groups_created: number
              next_cursor: string
              rows_examined: number
            }[]
          }
      reconcile_ambiguous_bulk_operation: {
        Args: {
          p_expected_revision: number
          p_op_key: string
          p_reason: string
        }
        Returns: Json
      }
      reconcile_stale_sg_files_batch: {
        Args: {
          p_batch_size?: number
          p_min_ratio?: number
          p_root_label: string
          p_run_id: string
        }
        Returns: {
          deactivated: number
          done: boolean
          guard_reason: string
          guard_state: string
          remaining: number
        }[]
      }
      reconcile_style_group_drift: {
        Args: { p_effective_tag_sample?: number }
        Returns: {
          assets_missing_or_wrong_group: number
          assets_with_unexpected_group: number
          effective_tag_drift_rate: number
          effective_tag_drifted_assets: number
          effective_tag_extra_rows: number
          effective_tag_missing_rows: number
          effective_tag_rows: number
          effective_tag_sample_assets: number
          grouped_assets: number
          live_assets: number
          observed_at: string
          orphan_group_references: number
          style_group_rows: number
          ungrouped_assets: number
        }[]
      }
      reconcile_style_group_stats_batch: {
        Args: { p_batch_size?: number; p_cursor?: string; p_sub?: string }
        Returns: {
          done: boolean
          next_cursor: string
          processed: number
          sub: string
        }[]
      }
      record_failed_sync_run: {
        Args: { p_error: string; p_source_name: string; p_stage: string }
        Returns: string
      }
      record_taxonomy_circuit_breaker_blocked_attempt: {
        Args: {
          p_actor?: string
          p_lane?: string
          p_payload?: Json
          p_reason: string
        }
        Returns: string
      }
      record_taxonomy_parallel_observation: {
        Args: { p_observation_date?: string; p_options?: Json }
        Returns: Json
      }
      record_taxonomy_sync_alert: {
        Args: {
          p_is_drill?: boolean
          p_observation_date?: string
          p_observation_id?: string
          p_payload?: Json
          p_reason: string
          p_related_run_id?: string
          p_severity: string
          p_source_name: string
        }
        Returns: string
      }
      refresh_dam_search_asset_document: {
        Args: { p_asset_id: string }
        Returns: undefined
      }
      refresh_dam_search_documents_batch: {
        Args: {
          p_asset_ids?: string[]
          p_limit?: number
          p_style_group_ids?: string[]
        }
        Returns: Json
      }
      refresh_dam_search_style_group_document: {
        Args: { p_style_group_id: string }
        Returns: undefined
      }
      refresh_sku_human_description: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      refresh_style_group_counts: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      refresh_style_group_counts_batch: {
        Args: { p_group_ids: string[] }
        Returns: number
      }
      refresh_style_group_counts_serialized: {
        Args: { p_group_ids: string[] }
        Returns: number
      }
      refresh_style_group_primaries: {
        Args: { p_group_ids: string[] }
        Returns: number
      }
      refresh_style_group_rich_metadata: {
        Args: { p_style_group_id: string }
        Returns: undefined
      }
      refresh_style_guide_file_tag_cache: {
        Args: { p_file_id: string }
        Returns: undefined
      }
      refresh_style_guide_folder_consensus_batch: {
        Args: {
          p_after_key?: string
          p_limit_folders?: number
          p_rule_version?: string
        }
        Returns: {
          done: boolean
          folders_processed: number
          next_cursor: string
          relationships_written: number
        }[]
      }
      refresh_style_guide_library_default_snapshot: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      refresh_style_guide_matviews:
        | {
            Args: { p_run_id?: string; p_search_batch_size?: number }
            Returns: {
              refreshed_at: string
              search_documents_synced: number
            }[]
          }
        | {
            Args: {
              p_run_id: string
              p_search_batch_size: number
              p_step: string
            }
            Returns: {
              refreshed_at: string
              search_documents_synced: number
            }[]
          }
      refresh_style_guide_matviews_job: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      refresh_style_tracker_item_bridge: {
        Args: Record<PropertyKey, never>
        Returns: {
          inserted_count: number
          total_count: number
          updated_count: number
        }[]
      }
      reject_style_guide_auto_tag: {
        Args: { p_file_id: string; p_tag_id: string }
        Returns: number
      }
      relink_dam_order_lines_bulk: { Args: { p_limit?: number }; Returns: Json }
      remove_style_guide_manual_tag: {
        Args: { p_file_id: string; p_tag_id: string }
        Returns: boolean
      }
      renew_agent_request: {
        Args: { p_agent_id: string; p_progress?: Json; p_request_id: string }
        Returns: boolean
      }
      replace_asset_ai_tag_result: {
        Args: {
          p_asset_id: string
          p_model: string
          p_source: string
          p_tags: Json
        }
        Returns: Json
      }
      replace_style_group_ai_profile: {
        Args: {
          p_description: string
          p_evidence_asset_ids?: string[]
          p_model: string
          p_source: string
          p_style_group_id: string
          p_tags?: Json
        }
        Returns: Json
      }
      replace_style_guide_deterministic_tags: {
        Args: {
          p_file_id: string
          p_input_fingerprint: string
          p_rule_version: string
          p_tags: Json
        }
        Returns: number
      }
      replace_style_guide_folder_consensus_tags: {
        Args: { p_file_id: string; p_rule_version: string; p_tags: Json }
        Returns: number
      }
      request_sg_reconcile: {
        Args: { p_root_labels: string[]; p_run_id: string }
        Returns: undefined
      }
      requeue_all_failed_sg_jobs: {
        Args: { p_limit?: number }
        Returns: number
      }
      require_dam_access: { Args: Record<PropertyKey, never>; Returns: boolean }
      reset_bulk_operation_submission_lease: {
        Args: {
          p_expected_revision: number
          p_http_status: number
          p_lease_token: string
          p_op_key: string
          p_provider_error: Json
          p_reason: string
          p_submission_owner: string
        }
        Returns: Json
      }
      reset_dam_search_embedding_errors: {
        Args: { p_document_type?: string; p_entity_ids?: string[] }
        Returns: number
      }
      reset_sg_search_embedding_errors: {
        Args: { p_style_guide_file_ids?: string[] }
        Returns: number
      }
      reset_stale_jobs: {
        Args: { p_timeout_minutes?: number }
        Returns: number
      }
      reset_taxonomy_circuit_breaker: {
        Args: { p_authorization: Json; p_lane?: string }
        Returns: Json
      }
      resolve_coldlion_triage: {
        Args: { p_action: string; p_line: string; p_target?: string }
        Returns: string
      }
      resolve_licensor_alias: { Args: { p_observed: string }; Returns: string }
      resolve_sku_files_used: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      resolve_sku_files_used_fuzzy: {
        Args: { p_threshold?: number }
        Returns: number
      }
      resolve_sku_style_guide_batch: {
        Args: { p_batch_size?: number }
        Returns: Json
      }
      resolve_sku_style_guide_links: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      retry_sg_render_errors:
        | { Args: { p_file_ids?: string[] }; Returns: number }
        | { Args: { p_file_ids?: string[]; p_limit?: number }; Returns: number }
      run_full_reconcile_style_group_stats: {
        Args: Record<PropertyKey, never>
        Returns: {
          counts_updated: number
          primaries_updated: number
        }[]
      }
      run_requested_sg_reconciles: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      save_character_suggestion: { Args: { p_row: Json }; Returns: boolean }
      search_assets_full_text: {
        Args: { p_limit?: number; p_query: string }
        Returns: {
          asset_id: string
          rank: number
          style_group_id: string
        }[]
      }
      search_dam_documents: {
        Args: {
          p_compute_anchor?: boolean
          p_document_types?: string[]
          p_filters: Json
          p_include_facets?: boolean
          p_limit: number
          p_min_rank?: number
          p_min_semantic_score?: number
          p_min_text_score?: number
          p_offset: number
          p_query: string
          p_query_embedding?: string
          p_query_text_embedding?: unknown
          p_text_score_margin?: number
        }
        Returns: {
          asset_id: string
          document_type: string
          entity_id: string
          facets: Json
          has_more: boolean
          keyword_rank: number
          rank: number
          semantic_rank: number
          style_group_id: string
          text_rank: number
          total_count: number
          total_group_files: number
        }[]
      }
      search_dam_documents_multi: {
        Args: {
          p_document_types?: string[]
          p_include_facets?: boolean
          p_limit: number
          p_min_rank?: number
          p_min_semantic_score?: number
          p_min_text_score?: number
          p_offset: number
          p_text_score_margin?: number
          p_variants: Json
        }
        Returns: {
          asset_id: string
          document_type: string
          entity_id: string
          facets: Json
          has_more: boolean
          keyword_rank: number
          rank: number
          semantic_rank: number
          style_group_id: string
          text_rank: number
          total_count: number
          total_group_files: number
        }[]
      }
      search_dam_image_similarity: {
        Args: {
          p_dino_weight?: number
          p_floor?: number
          p_limit?: number
          p_model_stamps?: string[]
          p_query_dino: unknown
          p_query_siglip: unknown
          p_top_k?: number
        }
        Returns: {
          asset_id: string
          combined_pct: number
          dino_pct: number
          filename: string
          relative_path: string
          siglip_pct: number
          sku: string
          thumbnail_url: string
        }[]
      }
      search_style_groups_full_text: {
        Args: { p_limit?: number; p_query: string }
        Returns: {
          rank: number
          style_group_id: string
        }[]
      }
      search_style_guide_library: {
        Args: {
          p_extensions?: string[]
          p_licensors?: string[]
          p_limit?: number
          p_modified_after?: string
          p_modified_before?: string
          p_offset?: number
          p_properties?: string[]
          p_query?: string
          p_sort?: string
          p_style_guides?: string[]
          p_tags?: string[]
        }
        Returns: Json
      }
      search_style_guide_library_v2: {
        Args: {
          p_extensions?: string[]
          p_fallback_query?: string
          p_include_facets?: boolean
          p_licensors?: string[]
          p_limit?: number
          p_min_semantic_score?: number
          p_modified_after?: string
          p_modified_before?: string
          p_offset?: number
          p_pdf_content_states?: string[]
          p_preview_states?: string[]
          p_properties?: string[]
          p_query?: string
          p_query_embedding?: string
          p_render_exception_states?: string[]
          p_result_mode?: string
          p_sort?: string
          p_style_guides?: string[]
          p_tags?: string[]
        }
        Returns: Json
      }
      search_style_tracker_link_candidates: {
        Args: {
          p_field_key: string
          p_limit?: number
          p_match_mode?: string
          p_query: string
        }
        Returns: {
          score: number
          target_id: string
          target_label: string
          target_schema: string
          target_table: string
        }[]
      }
      set_popdam_item_dismissed: {
        Args: { dismissed: boolean; item_keys: string[] }
        Returns: number
      }
      set_render_z_nas_password: {
        Args: { p_password: string }
        Returns: undefined
      }
      set_sg_nas_password: { Args: { p_password: string }; Returns: undefined }
      set_style_group_cover: {
        Args: { p_asset_id: string; p_group_id: string }
        Returns: undefined
      }
      sku_declared_style_guide_label: {
        Args: { p_text: string }
        Returns: string
      }
      style_group_key_for_sku: {
        Args: { p_relative_path: string }
        Returns: string
      }
      style_guide_label_norm: { Args: { p_label: string }; Returns: string }
      style_guide_refresh_source_signature: {
        Args: { p_sources: unknown[] }
        Returns: string
      }
      style_guide_tag_input_fingerprint: {
        Args: {
          p_file_extension: string
          p_filename: string
          p_modified_at: string
          p_relative_path: string
          p_size_bytes: number
        }
        Returns: string
      }
      sweep_ambiguous_bulk_operations: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      sync_clickup_tasks: {
        Args: { p_mode?: string; p_snapshot: Json }
        Returns: {
          locked: boolean
          mode: string
          rows_failed: number
          rows_inserted: number
          rows_seen: number
          rows_unchanged: number
          rows_updated: number
          snapshot_hash: string
          sync_run_id: string
          watermark_at: string
        }[]
      }
      sync_coldlion_licensors_properties: {
        Args: { p_link_expected?: Json; p_mode?: string; p_snapshot: Json }
        Returns: {
          cross_entity_collisions: number
          division_count: number
          licensor_rows: number
          mode: string
          property_rows: number
          rows_inserted: number
          rows_seen: number
          rows_unchanged: number
          rows_updated: number
          snapshot_hash: string
          sync_run_id: string
        }[]
      }
      sync_coldlion_vendors: {
        Args: { vendors_payload: Json }
        Returns: {
          rows_deleted: number
          rows_failed: number
          rows_inserted: number
          rows_seen: number
          rows_skipped: number
          rows_updated: number
          sync_run_id: string
        }[]
      }
      sync_new_items_into_style_tracker: {
        Args: { p_cutoff?: string; p_dry_run?: boolean }
        Returns: {
          deferred_count: number
          eligible_count: number
          inserted_count: number
        }[]
      }
      sync_opa_property_character: {
        Args: {
          p_max_shrink_fraction?: number
          p_mode?: string
          p_snapshot: Json
        }
        Returns: {
          captured_at: string
          distinct_character: number
          distinct_property: number
          mode: string
          rows_inserted: number
          rows_missing: number
          rows_seen: number
          rows_unchanged: number
          rows_updated: number
          snapshot_hash: string
        }[]
      }
      taxonomy_breaker_enforcement_status: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      taxonomy_circuit_breaker_state: {
        Args: { p_lane?: string }
        Returns: Json
      }
      transfer_style_tracker_staged_depth: {
        Args: { p_row_ids: string[] }
        Returns: {
          designflow_depth: string
          error_message: string
          item_id_pk: number
          item_number: string
          outcome: string
          staged_depth: string
          tracker_row_id: string
        }[]
      }
      trip_taxonomy_circuit_breaker: {
        Args: {
          p_actor?: string
          p_environment?: string
          p_failed_invariant: string
          p_is_drill?: boolean
          p_lane?: string
          p_payload?: Json
          p_provenance?: string
          p_reason: string
          p_related_run_id?: string
        }
        Returns: Json
      }
      update_bulk_operation: {
        Args: {
          p_expected_revision?: number
          p_lease_seconds?: number
          p_only_if_status?: string
          p_op_key: string
          p_op_state: Json
          p_submission_owner?: string
        }
        Returns: Json
      }
      update_bulk_operations_batch: { Args: { p_updates: Json }; Returns: Json }
      update_dam_order: {
        Args: {
          p_line_patches?: Json
          p_order_id: string
          p_order_patch?: Json
        }
        Returns: string
      }
      update_dam_order_tracking: {
        Args: { p_order_id: string; p_patch: Json }
        Returns: string
      }
      upsert_dam_order_customer_settings: {
        Args: { p_customer: string; p_suffix: string }
        Returns: undefined
      }
      upsert_dam_order_sample_depth: {
        Args: { p_customer: string; p_depth_inches: number; p_sku: string }
        Returns: undefined
      }
      upsert_dam_search_embedding: {
        Args: {
          p_content_sha256: string
          p_document_type: string
          p_embedding: string
          p_embedding_model?: string
          p_entity_id: string
          p_lease_token: string
        }
        Returns: boolean
      }
      upsert_dam_search_text_embedding: {
        Args: {
          p_document_type: string
          p_embedding: unknown
          p_entity_id: string
          p_input_sha256: string
          p_lease_token: string
          p_model: string
        }
        Returns: boolean
      }
      upsert_pdf_rich_extraction: {
        Args: {
          p_asset_id: string
          p_data: Json
          p_doc_kind: string
          p_model: string
          p_parse_error: string
          p_prompt_version: string
          p_schema_version: number
          p_sku: string
          p_source_text_sha256: string
          p_style_group_id: string
        }
        Returns: undefined
      }
      upsert_sg_search_embedding: {
        Args: {
          p_content_sha256: string
          p_embedding: string
          p_embedding_model?: string
          p_lease_token: string
          p_style_guide_file_id: string
        }
        Returns: boolean
      }
      upsert_style_guide_crawl_files: {
        Args: { p_rows: Json; p_run_id: string }
        Returns: {
          id: string
        }[]
      }
      upsert_style_tracker_value_resolution: {
        Args: {
          p_field_key: string
          p_local_value?: string
          p_raw_value: string
          p_resolution_type: string
          p_target_id?: string
          p_target_label?: string
          p_target_schema?: string
          p_target_table?: string
        }
        Returns: unknown
        SetofOptions: {
          from: "*"
          to: "style_tracker_value_resolution"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      verify_coldlion_approved_mapping_identity: {
        Args: { p_expected?: Json; p_input: Json; p_sample_limit?: number }
        Returns: Json
      }
    }
    Enums: {
      app_name: "popdam" | "styleguides"
      app_role: "admin" | "user"
      art_source:
        | "freelancer"
        | "straight_style_guide"
        | "style_guide_composition"
      asset_status: "pending" | "processing" | "tagged" | "error"
      asset_type:
        | "art_piece"
        | "product"
        | "packaging"
        | "tech_pack"
        | "photography"
      checkout_status:
        | "active"
        | "checkin_queued"
        | "uploading"
        | "verifying"
        | "complete"
        | "discarded"
        | "error"
        | "conflict"
      file_type: "psd" | "ai" | "jpg" | "png" | "pdf"
      queue_status:
        | "pending"
        | "claimed"
        | "processing"
        | "completed"
        | "failed"
      workflow_status:
        | "product_ideas"
        | "concept_approved"
        | "in_development"
        | "freelancer_art"
        | "discontinued"
        | "in_process"
        | "customer_adopted"
        | "licensor_approved"
        | "other"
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
  api: {
    Enums: {},
  },
  core: {
    Enums: {
      relationship_evidence_kind: [
        "direct_source_assertion",
        "inferred",
        "co_occurrence",
      ],
    },
  },
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      app_name: ["popdam", "styleguides"],
      app_role: ["admin", "user"],
      art_source: [
        "freelancer",
        "straight_style_guide",
        "style_guide_composition",
      ],
      asset_status: ["pending", "processing", "tagged", "error"],
      asset_type: [
        "art_piece",
        "product",
        "packaging",
        "tech_pack",
        "photography",
      ],
      checkout_status: [
        "active",
        "checkin_queued",
        "uploading",
        "verifying",
        "complete",
        "discarded",
        "error",
        "conflict",
      ],
      file_type: ["psd", "ai", "jpg", "png", "pdf"],
      queue_status: ["pending", "claimed", "processing", "completed", "failed"],
      workflow_status: [
        "product_ideas",
        "concept_approved",
        "in_development",
        "freelancer_art",
        "discontinued",
        "in_process",
        "customer_adopted",
        "licensor_approved",
        "other",
      ],
    },
  },
} as const
