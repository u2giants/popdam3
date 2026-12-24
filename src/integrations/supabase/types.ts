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
      _bak_functional_wall_20261204: {
        Row: {
          k: string | null
          row: Json | null
        }
        ComputedFields: never
        Insert: {
          k?: string | null
          row?: Json | null
        }
        Update: {
          k?: string | null
          row?: Json | null
        }
        Relationships: []
      }
      _bak_subq_fix_20261203: {
        Row: {
          ai_model: string | null
          ai_prompt_version: string | null
          classification_source: string | null
          confidence: number | null
          created_at: string | null
          erp_item_id: string | null
          external_id: string | null
          id: string | null
          input_context: Json | null
          item_identity_status: string | null
          plm_item_id: string | null
          predicted_category: string | null
          rationale: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string | null
        }
        ComputedFields: never
        Insert: {
          ai_model?: string | null
          ai_prompt_version?: string | null
          classification_source?: string | null
          confidence?: number | null
          created_at?: string | null
          erp_item_id?: string | null
          external_id?: string | null
          id?: string | null
          input_context?: Json | null
          item_identity_status?: string | null
          plm_item_id?: string | null
          predicted_category?: string | null
          rationale?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string | null
        }
        Update: {
          ai_model?: string | null
          ai_prompt_version?: string | null
          classification_source?: string | null
          confidence?: number | null
          created_at?: string | null
          erp_item_id?: string | null
          external_id?: string | null
          id?: string | null
          input_context?: Json | null
          item_identity_status?: string | null
          plm_item_id?: string | null
          predicted_category?: string | null
          rationale?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string | null
        }
        Relationships: []
      }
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
