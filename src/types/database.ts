export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      graphql: {
        Args: { extensions?: Json; operationName?: string; query?: string; variables?: Json };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  public: {
    Tables: {
      chips_played: {
        Row: {
          chip: string;
          gameweek_id: number;
          played_at: string;
          side_id: number | null;
          user_id: string;
        };
        Insert: {
          chip: string;
          gameweek_id: number;
          played_at?: string;
          side_id?: number | null;
          user_id: string;
        };
        Update: {
          chip?: string;
          gameweek_id?: number;
          played_at?: string;
          side_id?: number | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'chips_played_gameweek_id_fkey';
            columns: ['gameweek_id'];
            isOneToOne: false;
            referencedRelation: 'gameweeks';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'chips_played_side_id_fkey';
            columns: ['side_id'];
            isOneToOne: false;
            referencedRelation: 'sides';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'chips_played_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      cup_seeds: {
        Row: {
          display_name: string;
          gameweek_id: number;
          seed: number;
          team_name: string;
          user_id: string | null;
        };
        Insert: {
          display_name: string;
          gameweek_id: number;
          seed: number;
          team_name: string;
          user_id?: string | null;
        };
        Update: {
          display_name?: string;
          gameweek_id?: number;
          seed?: number;
          team_name?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'cup_seeds_gameweek_id_fkey';
            columns: ['gameweek_id'];
            isOneToOne: false;
            referencedRelation: 'gameweeks';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'cup_seeds_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      fixtures: {
        Row: {
          auto_synced_at: string | null;
          competition: string | null;
          eh_fixture_id: string | null;
          gameweek_id: number;
          goals_against: number | null;
          goals_for: number | null;
          id: number;
          is_home: boolean;
          kickoff: string;
          lineup_imported_at: string | null;
          opponent: string;
          pitchero_imported_at: string | null;
          score_overridden: boolean;
          side_id: number;
          stats_complete: boolean;
          stats_locked: boolean;
          walkover: string | null;
          withheld_count: number;
        };
        Insert: {
          auto_synced_at?: string | null;
          competition?: string | null;
          eh_fixture_id?: string | null;
          gameweek_id: number;
          goals_against?: number | null;
          goals_for?: number | null;
          id?: number;
          is_home?: boolean;
          kickoff: string;
          lineup_imported_at?: string | null;
          opponent: string;
          pitchero_imported_at?: string | null;
          score_overridden?: boolean;
          side_id: number;
          stats_complete?: boolean;
          stats_locked?: boolean;
          walkover?: string | null;
          withheld_count?: number;
        };
        Update: {
          auto_synced_at?: string | null;
          competition?: string | null;
          eh_fixture_id?: string | null;
          gameweek_id?: number;
          goals_against?: number | null;
          goals_for?: number | null;
          id?: number;
          is_home?: boolean;
          kickoff?: string;
          lineup_imported_at?: string | null;
          opponent?: string;
          pitchero_imported_at?: string | null;
          score_overridden?: boolean;
          side_id?: number;
          stats_complete?: boolean;
          stats_locked?: boolean;
          walkover?: string | null;
          withheld_count?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'fixtures_gameweek_id_fkey';
            columns: ['gameweek_id'];
            isOneToOne: false;
            referencedRelation: 'gameweeks';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'fixtures_side_id_fkey';
            columns: ['side_id'];
            isOneToOne: false;
            referencedRelation: 'sides';
            referencedColumns: ['id'];
          },
        ];
      };
      gameweek_pricing: {
        Row: {
          applied_at: string;
          gameweek_id: number;
        };
        Insert: {
          applied_at?: string;
          gameweek_id: number;
        };
        Update: {
          applied_at?: string;
          gameweek_id?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'gameweek_pricing_gameweek_id_fkey';
            columns: ['gameweek_id'];
            isOneToOne: true;
            referencedRelation: 'gameweeks';
            referencedColumns: ['id'];
          },
        ];
      };
      gameweeks: {
        Row: {
          deadline: string;
          deadline_manual: boolean;
          id: number;
          start_date: string;
        };
        Insert: {
          deadline: string;
          deadline_manual?: boolean;
          id?: number;
          start_date: string;
        };
        Update: {
          deadline?: string;
          deadline_manual?: boolean;
          id?: number;
          start_date?: string;
        };
        Relationships: [];
      };
      league_cache: {
        Row: {
          gameweek_id: number;
          points: number;
          user_id: string;
        };
        Insert: {
          gameweek_id: number;
          points: number;
          user_id: string;
        };
        Update: {
          gameweek_id?: number;
          points?: number;
          user_id?: string;
        };
        Relationships: [];
      };
      league_cache_state: {
        Row: {
          built_gameweeks: number[];
          built_version: number;
          id: number;
          version: number;
        };
        Insert: {
          built_gameweeks?: number[];
          built_version?: number;
          id?: number;
          version?: number;
        };
        Update: {
          built_gameweeks?: number[];
          built_version?: number;
          id?: number;
          version?: number;
        };
        Relationships: [];
      };
      league_settings: {
        Row: {
          budget: number;
          cup_start: number;
          fdr_live: boolean;
          formations: string[];
          id: number;
          late_entry_until: string | null;
          max_free_transfers: number;
          max_per_side: number;
          scoring_from: string | null;
          squad_size: number;
          training_from: string | null;
          transfer_hit: number;
          transfers_per_gameweek: number;
        };
        Insert: {
          budget?: number;
          cup_start?: number;
          fdr_live?: boolean;
          formations?: string[];
          id?: number;
          late_entry_until?: string | null;
          max_free_transfers?: number;
          max_per_side?: number;
          scoring_from?: string | null;
          squad_size?: number;
          training_from?: string | null;
          transfer_hit?: number;
          transfers_per_gameweek?: number;
        };
        Update: {
          budget?: number;
          cup_start?: number;
          fdr_live?: boolean;
          formations?: string[];
          id?: number;
          late_entry_until?: string | null;
          max_free_transfers?: number;
          max_per_side?: number;
          scoring_from?: string | null;
          squad_size?: number;
          training_from?: string | null;
          transfer_hit?: number;
          transfers_per_gameweek?: number;
        };
        Relationships: [];
      };
      league_tables: {
        Row: {
          is_us: boolean;
          played: number;
          points: number;
          position: number;
          side_id: number;
          team_name: string;
          teams: number;
          updated_at: string;
        };
        Insert: {
          is_us?: boolean;
          played?: number;
          points?: number;
          position: number;
          side_id: number;
          team_name: string;
          teams: number;
          updated_at?: string;
        };
        Update: {
          is_us?: boolean;
          played?: number;
          points?: number;
          position?: number;
          side_id?: number;
          team_name?: string;
          teams?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'league_tables_side_id_fkey';
            columns: ['side_id'];
            isOneToOne: false;
            referencedRelation: 'sides';
            referencedColumns: ['id'];
          },
        ];
      };
      manager_log: {
        Row: {
          actor: string | null;
          at: string;
          id: number;
          new_data: Json | null;
          old_data: Json | null;
          op: string;
          row_id: string;
          table_name: string;
          tx: number;
          undone_at: string | null;
          undone_by: string | null;
        };
        Insert: {
          actor?: string | null;
          at?: string;
          id?: never;
          new_data?: Json | null;
          old_data?: Json | null;
          op: string;
          row_id: string;
          table_name: string;
          tx?: number;
          undone_at?: string | null;
          undone_by?: string | null;
        };
        Update: {
          actor?: string | null;
          at?: string;
          id?: never;
          new_data?: Json | null;
          old_data?: Json | null;
          op?: string;
          row_id?: string;
          table_name?: string;
          tx?: number;
          undone_at?: string | null;
          undone_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'manager_log_actor_fkey';
            columns: ['actor'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'manager_log_undone_by_fkey';
            columns: ['undone_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      manager_reminder_log: {
        Row: {
          day: string;
          sent_at: string;
          slot: string;
        };
        Insert: {
          day: string;
          sent_at?: string;
          slot: string;
        };
        Update: {
          day?: string;
          sent_at?: string;
          slot?: string;
        };
        Relationships: [];
      };
      one_off_runs: {
        Row: {
          name: string;
          ran_at: string;
        };
        Insert: {
          name: string;
          ran_at?: string;
        };
        Update: {
          name?: string;
          ran_at?: string;
        };
        Relationships: [];
      };
      performances: {
        Row: {
          assists: number;
          edited: boolean;
          fixture_id: number;
          goals: number;
          green_cards: number;
          id: number;
          player_id: number;
          player_of_match: boolean;
          red_cards: number;
          shirt: string | null;
          yellow_cards: number;
        };
        Insert: {
          assists?: number;
          edited?: boolean;
          fixture_id: number;
          goals?: number;
          green_cards?: number;
          id?: number;
          player_id: number;
          player_of_match?: boolean;
          red_cards?: number;
          shirt?: string | null;
          yellow_cards?: number;
        };
        Update: {
          assists?: number;
          edited?: boolean;
          fixture_id?: number;
          goals?: number;
          green_cards?: number;
          id?: number;
          player_id?: number;
          player_of_match?: boolean;
          red_cards?: number;
          shirt?: string | null;
          yellow_cards?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'performances_fixture_id_fkey';
            columns: ['fixture_id'];
            isOneToOne: false;
            referencedRelation: 'fixtures';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'performances_player_id_fkey';
            columns: ['player_id'];
            isOneToOne: false;
            referencedRelation: 'players';
            referencedColumns: ['id'];
          },
        ];
      };
      performances_removed: {
        Row: {
          fixture_id: number;
          player_id: number;
        };
        Insert: {
          fixture_id: number;
          player_id: number;
        };
        Update: {
          fixture_id?: number;
          player_id?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'performances_removed_fixture_id_fkey';
            columns: ['fixture_id'];
            isOneToOne: false;
            referencedRelation: 'fixtures';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'performances_removed_player_id_fkey';
            columns: ['player_id'];
            isOneToOne: false;
            referencedRelation: 'players';
            referencedColumns: ['id'];
          },
        ];
      };
      picks: {
        Row: {
          bench_order: number | null;
          gameweek_id: number;
          is_captain: boolean;
          is_vice: boolean;
          player_id: number;
          user_id: string;
        };
        Insert: {
          bench_order?: number | null;
          gameweek_id: number;
          is_captain?: boolean;
          is_vice?: boolean;
          player_id: number;
          user_id: string;
        };
        Update: {
          bench_order?: number | null;
          gameweek_id?: number;
          is_captain?: boolean;
          is_vice?: boolean;
          player_id?: number;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'picks_gameweek_id_fkey';
            columns: ['gameweek_id'];
            isOneToOne: false;
            referencedRelation: 'gameweeks';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'picks_player_id_fkey';
            columns: ['player_id'];
            isOneToOne: false;
            referencedRelation: 'players';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'picks_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      pitchero_lineups: {
        Row: {
          fixture_id: number;
          name: string;
          pitchero_player_id: number;
          position: string | null;
          shirt: string | null;
          starter: boolean;
        };
        Insert: {
          fixture_id: number;
          name: string;
          pitchero_player_id: number;
          position?: string | null;
          shirt?: string | null;
          starter?: boolean;
        };
        Update: {
          fixture_id?: number;
          name?: string;
          pitchero_player_id?: number;
          position?: string | null;
          shirt?: string | null;
          starter?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: 'pitchero_lineups_fixture_id_fkey';
            columns: ['fixture_id'];
            isOneToOne: false;
            referencedRelation: 'fixtures';
            referencedColumns: ['id'];
          },
        ];
      };
      player_aliases: {
        Row: {
          alias: string;
          player_id: number;
        };
        Insert: {
          alias: string;
          player_id: number;
        };
        Update: {
          alias?: string;
          player_id?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'player_aliases_player_id_fkey';
            columns: ['player_id'];
            isOneToOne: false;
            referencedRelation: 'players';
            referencedColumns: ['id'];
          },
        ];
      };
      player_eh_aliases: {
        Row: {
          created_at: string;
          eh_member_id: string;
          player_id: number;
        };
        Insert: {
          created_at?: string;
          eh_member_id: string;
          player_id: number;
        };
        Update: {
          created_at?: string;
          eh_member_id?: string;
          player_id?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'player_eh_aliases_player_id_fkey';
            columns: ['player_id'];
            isOneToOne: false;
            referencedRelation: 'players';
            referencedColumns: ['id'];
          },
        ];
      };
      player_status: {
        Row: {
          back_by: string | null;
          note: string | null;
          player_id: number;
          set_at: string;
          set_by: string | null;
          source: string;
          status: string;
        };
        Insert: {
          back_by?: string | null;
          note?: string | null;
          player_id: number;
          set_at?: string;
          set_by?: string | null;
          source?: string;
          status: string;
        };
        Update: {
          back_by?: string | null;
          note?: string | null;
          player_id?: number;
          set_at?: string;
          set_by?: string | null;
          source?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'player_status_player_id_fkey';
            columns: ['player_id'];
            isOneToOne: true;
            referencedRelation: 'players';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'player_status_set_by_fkey';
            columns: ['set_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      players: {
        Row: {
          active: boolean;
          eh_member_id: string | null;
          id: number;
          name: string;
          name_withheld: boolean;
          needs_review: boolean;
          position: string;
          position_confirmed: boolean;
          price: number;
          side_id: number;
          side_locked: boolean;
        };
        Insert: {
          active?: boolean;
          eh_member_id?: string | null;
          id?: number;
          name: string;
          name_withheld?: boolean;
          needs_review?: boolean;
          position: string;
          position_confirmed?: boolean;
          price?: number;
          side_id: number;
          side_locked?: boolean;
        };
        Update: {
          active?: boolean;
          eh_member_id?: string | null;
          id?: number;
          name?: string;
          name_withheld?: boolean;
          needs_review?: boolean;
          position?: string;
          position_confirmed?: boolean;
          price?: number;
          side_id?: number;
          side_locked?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: 'players_side_id_fkey';
            columns: ['side_id'];
            isOneToOne: false;
            referencedRelation: 'sides';
            referencedColumns: ['id'];
          },
        ];
      };
      price_changes: {
        Row: {
          created_at: string;
          gameweek_id: number | null;
          id: number;
          new_price: number;
          old_price: number;
          player_id: number;
          reason: string;
        };
        Insert: {
          created_at?: string;
          gameweek_id?: number | null;
          id?: number;
          new_price: number;
          old_price: number;
          player_id: number;
          reason: string;
        };
        Update: {
          created_at?: string;
          gameweek_id?: number | null;
          id?: number;
          new_price?: number;
          old_price?: number;
          player_id?: number;
          reason?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'price_changes_gameweek_id_fkey';
            columns: ['gameweek_id'];
            isOneToOne: false;
            referencedRelation: 'gameweeks';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'price_changes_player_id_fkey';
            columns: ['player_id'];
            isOneToOne: false;
            referencedRelation: 'players';
            referencedColumns: ['id'];
          },
        ];
      };
      profiles: {
        Row: {
          created_at: string;
          display_name: string;
          id: string;
          is_admin: boolean;
          is_super: boolean;
          late_entry_gameweek: number | null;
          remind_only_unsaved: boolean;
          side_id: number | null;
          team_name: string;
        };
        Insert: {
          created_at?: string;
          display_name: string;
          id: string;
          is_admin?: boolean;
          is_super?: boolean;
          late_entry_gameweek?: number | null;
          remind_only_unsaved?: boolean;
          side_id?: number | null;
          team_name: string;
        };
        Update: {
          created_at?: string;
          display_name?: string;
          id?: string;
          is_admin?: boolean;
          is_super?: boolean;
          late_entry_gameweek?: number | null;
          remind_only_unsaved?: boolean;
          side_id?: number | null;
          team_name?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'profiles_late_entry_gameweek_fkey';
            columns: ['late_entry_gameweek'];
            isOneToOne: false;
            referencedRelation: 'gameweeks';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'profiles_side_id_fkey';
            columns: ['side_id'];
            isOneToOne: false;
            referencedRelation: 'sides';
            referencedColumns: ['id'];
          },
        ];
      };
      push_subscriptions: {
        Row: {
          auth: string;
          created_at: string;
          endpoint: string;
          id: number;
          p256dh: string;
          user_id: string;
        };
        Insert: {
          auth: string;
          created_at?: string;
          endpoint: string;
          id?: never;
          p256dh: string;
          user_id: string;
        };
        Update: {
          auth?: string;
          created_at?: string;
          endpoint?: string;
          id?: never;
          p256dh?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'push_subscriptions_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      reminder_log: {
        Row: {
          gameweek_id: number;
          kind: string;
          sent_at: string;
        };
        Insert: {
          gameweek_id: number;
          kind: string;
          sent_at?: string;
        };
        Update: {
          gameweek_id?: number;
          kind?: string;
          sent_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'reminder_log_gameweek_id_fkey';
            columns: ['gameweek_id'];
            isOneToOne: false;
            referencedRelation: 'gameweeks';
            referencedColumns: ['id'];
          },
        ];
      };
      sides: {
        Row: {
          competition: string | null;
          eh_slug: string | null;
          id: number;
          name: string;
          pitchero_team_id: number | null;
          short_name: string;
          sort_order: number;
        };
        Insert: {
          competition?: string | null;
          eh_slug?: string | null;
          id?: number;
          name: string;
          pitchero_team_id?: number | null;
          short_name: string;
          sort_order?: number;
        };
        Update: {
          competition?: string | null;
          eh_slug?: string | null;
          id?: number;
          name?: string;
          pitchero_team_id?: number | null;
          short_name?: string;
          sort_order?: number;
        };
        Relationships: [];
      };
      squad_banks: {
        Row: {
          bank: number;
          gameweek_id: number;
          user_id: string;
        };
        Insert: {
          bank: number;
          gameweek_id: number;
          user_id: string;
        };
        Update: {
          bank?: number;
          gameweek_id?: number;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'squad_banks_gameweek_id_fkey';
            columns: ['gameweek_id'];
            isOneToOne: false;
            referencedRelation: 'gameweeks';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'squad_banks_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      sync_status: {
        Row: {
          last_ok_at: string | null;
          message: string;
          ok: boolean;
          side_id: number | null;
          source: string;
          synced_at: string;
        };
        Insert: {
          last_ok_at?: string | null;
          message?: string;
          ok: boolean;
          side_id?: number | null;
          source: string;
          synced_at?: string;
        };
        Update: {
          last_ok_at?: string | null;
          message?: string;
          ok?: boolean;
          side_id?: number | null;
          source?: string;
          synced_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'sync_status_side_id_fkey';
            columns: ['side_id'];
            isOneToOne: false;
            referencedRelation: 'sides';
            referencedColumns: ['id'];
          },
        ];
      };
      training_attendance: {
        Row: {
          manual: boolean;
          player_id: number;
          session: number;
          trained_on: string;
        };
        Insert: {
          manual?: boolean;
          player_id: number;
          session?: number;
          trained_on: string;
        };
        Update: {
          manual?: boolean;
          player_id?: number;
          session?: number;
          trained_on?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'training_attendance_player_id_fkey';
            columns: ['player_id'];
            isOneToOne: false;
            referencedRelation: 'players';
            referencedColumns: ['id'];
          },
        ];
      };
      transfer_hit_waivers: {
        Row: {
          gameweek_id: number;
          reason: string | null;
          user_id: string;
          waived_at: string;
        };
        Insert: {
          gameweek_id: number;
          reason?: string | null;
          user_id: string;
          waived_at?: string;
        };
        Update: {
          gameweek_id?: number;
          reason?: string | null;
          user_id?: string;
          waived_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'transfer_hit_waivers_gameweek_id_fkey';
            columns: ['gameweek_id'];
            isOneToOne: false;
            referencedRelation: 'gameweeks';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'transfer_hit_waivers_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      upload_log: {
        Row: {
          at: string;
          by_user: string | null;
          id: number;
          kind: string;
        };
        Insert: {
          at?: string;
          by_user?: string | null;
          id?: never;
          kind: string;
        };
        Update: {
          at?: string;
          by_user?: string | null;
          id?: never;
          kind?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'upload_log_by_user_fkey';
            columns: ['by_user'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      user_last_seen: {
        Row: {
          seen_at: string;
          user_id: string;
        };
        Insert: {
          seen_at?: string;
          user_id: string;
        };
        Update: {
          seen_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'user_last_seen_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: true;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      vapid_keys: {
        Row: {
          id: number;
          private_key: string;
          public_key: string;
        };
        Insert: {
          id?: number;
          private_key: string;
          public_key: string;
        };
        Update: {
          id?: number;
          private_key?: string;
          public_key?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      player_gameweek_points: {
        Row: {
          gameweek_id: number | null;
          player_id: number | null;
          points: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'fixtures_gameweek_id_fkey';
            columns: ['gameweek_id'];
            isOneToOne: false;
            referencedRelation: 'gameweeks';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'performances_player_id_fkey';
            columns: ['player_id'];
            isOneToOne: false;
            referencedRelation: 'players';
            referencedColumns: ['id'];
          },
        ];
      };
      player_price_trend: {
        Row: {
          change: number | null;
          gameweek_id: number | null;
          player_id: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'price_changes_gameweek_id_fkey';
            columns: ['gameweek_id'];
            isOneToOne: false;
            referencedRelation: 'gameweeks';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'price_changes_player_id_fkey';
            columns: ['player_id'];
            isOneToOne: false;
            referencedRelation: 'players';
            referencedColumns: ['id'];
          },
        ];
      };
      player_season_points: {
        Row: {
          player_id: number | null;
          points: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'performances_player_id_fkey';
            columns: ['player_id'];
            isOneToOne: false;
            referencedRelation: 'players';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Functions: {
      add_fixture: {
        Args: {
          p_competition: string;
          p_is_home: boolean;
          p_kickoff: string;
          p_opponent: string;
          p_side_id: number;
        };
        Returns: number;
      };
      admin_users: {
        Args: Record<PropertyKey, never>;
        Returns: {
          created_at: string;
          display_name: string;
          email: string;
          id: string;
          is_admin: boolean;
          is_super: boolean;
          team_name: string;
        }[];
      };
      apply_due_price_changes: { Args: Record<PropertyKey, never>; Returns: Json };
      apply_pitchero_availability: { Args: { p_flags: Json }; Returns: number };
      apply_price_changes: { Args: { p_gameweek: number }; Returns: number };
      apply_training: {
        Args: { p_aliases: Json; p_days: string[]; p_rows: Json };
        Returns: number;
      };
      bank_before_next: { Args: Record<PropertyKey, never>; Returns: number };
      call_eh_sync: { Args: Record<PropertyKey, never>; Returns: boolean };
      call_reminders: { Args: Record<PropertyKey, never>; Returns: boolean };
      cancel_chip: { Args: Record<PropertyKey, never>; Returns: undefined };
      copy_squad: { Args: { p_from: number; p_to: number; p_user: string }; Returns: undefined };
      cup_draw: {
        Args: Record<PropertyKey, never>;
        Returns: {
          display_name: string;
          seed: number;
          team_name: string;
          user_id: string;
        }[];
      };
      cup_entrants: { Args: { p_gameweek: number }; Returns: string[] };
      delete_my_account: { Args: { p_team_name: string }; Returns: undefined };
      ensure_gameweek: { Args: { p_day: string }; Returns: number };
      fixture_difficulty: {
        Args: Record<PropertyKey, never>;
        Returns: {
          fixture_id: number;
          our_place: number;
          place: number;
          teams: number;
        }[];
      };
      fixtures_due_for_sync: { Args: { p_now?: string }; Returns: number[] };
      free_transfers: { Args: { p_gameweek: number; p_user: string }; Returns: number };
      gameweek_ownership: {
        Args: { p_gameweek: number };
        Returns: {
          captained: number;
          picked: number;
          player_id: number;
        }[];
      };
      gameweek_summary: {
        Args: { p_gameweek: number };
        Returns: {
          bench_points: number;
          captain_id: number;
          display_name: string;
          points: number;
          rank_after: number;
          rank_before: number;
          side_id: number;
          team_name: string;
          total: number;
          user_id: string;
        }[];
      };
      import_fixtures: {
        Args: { p_competition: string; p_rows: Json; p_side_id: number };
        Returns: Json;
      };
      import_league_table: { Args: { p_rows: Json; p_side_id: number }; Returns: number };
      import_lineup: {
        Args: { p_fixture_id: number; p_players: Json; p_withheld: number };
        Returns: Json;
      };
      import_pitchero: {
        Args: { p_fixture_id: number; p_lineup: Json; p_potm: Json };
        Returns: Json;
      };
      in_late_entry: { Args: Record<PropertyKey, never>; Returns: boolean };
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean };
      is_super: { Args: Record<PropertyKey, never>; Returns: boolean };
      last_seen_all: {
        Args: Record<PropertyKey, never>;
        Returns: {
          seen_at: string;
          user_id: string;
        }[];
      };
      league_points: {
        Args: Record<PropertyKey, never>;
        Returns: {
          gameweek_id: number;
          points: number;
          user_id: string;
        }[];
      };
      league_table: {
        Args: Record<PropertyKey, never>;
        Returns: {
          display_name: string;
          latest: number;
          rank: number;
          team_name: string;
          total: number;
          user_id: string;
        }[];
      };
      log_account_removal: { Args: { p_user: string }; Returns: undefined };
      manager_phones: {
        Args: Record<PropertyKey, never>;
        Returns: {
          auth: string;
          endpoint: string;
          p256dh: string;
        }[];
      };
      manager_uploads_missing: {
        Args: Record<PropertyKey, never>;
        Returns: {
          availability: boolean;
          training: boolean;
        }[];
      };
      merge_players: {
        Args: { p_from: number; p_into: number; p_same_person?: boolean };
        Returns: undefined;
      };
      merge_players_core: { Args: { p_from: number; p_into: number }; Returns: undefined };
      name_key: { Args: { p_name: string }; Returns: string };
      names_close: { Args: { p_a: string; p_b: string }; Returns: boolean };
      performance_points:
        | {
            Args: {
              p_assists: number;
              p_goals: number;
              p_goals_against: number;
              p_goals_for: number;
              p_green: number;
              p_player_of_match: boolean;
              p_position: string;
              p_red: number;
              p_yellow: number;
            };
            Returns: number;
          }
        | {
            Args: {
              p_assists: number;
              p_goals: number;
              p_goals_against: number;
              p_goals_for: number;
              p_green: number;
              p_is_home: boolean;
              p_player_of_match: boolean;
              p_position: string;
              p_red: number;
              p_yellow: number;
            };
            Returns: number;
          }
        | {
            Args: {
              p_assists: number;
              p_goals: number;
              p_goals_against: number;
              p_goals_for: number;
              p_green: number;
              p_is_home: boolean;
              p_player_of_match: boolean;
              p_position: string;
              p_red: number;
              p_walkover: boolean;
              p_yellow: number;
            };
            Returns: number;
          };
      play_chip: { Args: { p_chip: string; p_side_id?: number }; Returns: number };
      player_for_eh: { Args: { p_member_id: string }; Returns: number };
      player_market: {
        Args: Record<PropertyKey, never>;
        Returns: {
          captained_by: number;
          player_id: number;
          selected_by: number;
          transfers_in: number;
          transfers_out: number;
        }[];
      };
      price_after: { Args: { p_avg: number; p_points: number; p_price: number }; Returns: number };
      price_ceiling: { Args: Record<PropertyKey, never>; Returns: number };
      price_floor: { Args: Record<PropertyKey, never>; Returns: number };
      price_preview: {
        Args: Record<PropertyKey, never>;
        Returns: {
          average: number;
          gameweek_id: number;
          name: string;
          new_price: number;
          old_price: number;
          owned: number;
          player_id: number;
          player_position: string;
          points: number;
          side_id: number;
        }[];
      };
      record_sync_results: { Args: { p_results: Json }; Returns: undefined };
      refresh_deadline: { Args: { p_gameweek_id: number }; Returns: undefined };
      refresh_player_sides: { Args: Record<PropertyKey, never>; Returns: number };
      reminder_targets: {
        Args: { p_gameweek: number };
        Returns: {
          auth: string;
          endpoint: string;
          free: number;
          has_squad: boolean;
          no_game: string[];
          p256dh: string;
          user_id: string;
        }[];
      };
      remove_user: { Args: { p_team_name: string; p_user: string }; Returns: undefined };
      require_admin: { Args: Record<PropertyKey, never>; Returns: undefined };
      reset_match_edits: { Args: { p_fixture_id: number }; Returns: undefined };
      run_due_sync: { Args: Record<PropertyKey, never>; Returns: number };
      run_weekend_sync: { Args: Record<PropertyKey, never>; Returns: boolean };
      save_match_stats: {
        Args: {
          p_complete: boolean;
          p_fixture_id: number;
          p_goals_against: number;
          p_goals_for: number;
          p_stats: Json;
        };
        Returns: undefined;
      };
      save_push_subscription: {
        Args: { p_auth: string; p_endpoint: string; p_p256dh: string };
        Returns: undefined;
      };
      save_squad: {
        Args: { p_bench: number[]; p_captain_id: number; p_starters: number[]; p_vice_id: number };
        Returns: number;
      };
      season_half: { Args: { p_date: string }; Returns: number };
      season_of: { Args: { p_date: string }; Returns: number };
      set_admin: { Args: { p_user: string; p_value: boolean }; Returns: undefined };
      set_deadline: { Args: { p_deadline: string; p_gameweek_id: number }; Returns: undefined };
      set_prices_from_points: { Args: Record<PropertyKey, never>; Returns: number };
      set_stats_lock: { Args: { p_fixture_id: number; p_locked: boolean }; Returns: undefined };
      set_training_day: {
        Args: { p_day: string; p_player: number; p_trained: boolean };
        Returns: undefined;
      };
      set_training_session: {
        Args: { p_day: string; p_player: number; p_session: number; p_trained: boolean };
        Returns: undefined;
      };
      squad_fits_quota: { Args: { p_ids: number[] }; Returns: boolean };
      squad_for: {
        Args: { p_gameweek: number; p_user: string };
        Returns: {
          bench_order: number;
          bus_points: number;
          counts: boolean;
          doubled: boolean;
          is_captain: boolean;
          is_vice: boolean;
          played: boolean;
          player_id: number;
          points: number;
          sub: string;
          training: number;
        }[];
      };
      squad_lineup: {
        Args: { p_gameweek: number; p_user: string };
        Returns: {
          bench_order: number;
          bus_points: number;
          counts: boolean;
          doubled: boolean;
          is_captain: boolean;
          is_vice: boolean;
          played: boolean;
          player_id: number;
          points: number;
          sub: string;
          training: number;
        }[];
      };
      squad_source_gameweek: { Args: { p_gameweek: number; p_user: string }; Returns: number };
      teams_without_squad: { Args: Record<PropertyKey, never>; Returns: string[] };
      touch_last_seen: { Args: Record<PropertyKey, never>; Returns: undefined };
      training_points: { Args: { p_gameweek: number; p_player: number }; Returns: number };
      transfer_hit: { Args: { p_gameweek: number; p_user: string }; Returns: number };
      transfer_summary: {
        Args: { p_gameweek: number; p_user: string };
        Returns: {
          free: number;
          hit: number;
          used: number;
        }[];
      };
      transfers_used: { Args: { p_gameweek: number; p_user: string }; Returns: number };
      undo_change: { Args: { p_id: number }; Returns: number };
      vapid_public_key: { Args: Record<PropertyKey, never>; Returns: string };
      weekend_sync_due: { Args: { p_now?: string }; Returns: boolean };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, 'public'>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    ? (DefaultSchema['Tables'] & DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema['Enums'] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
    ? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema['CompositeTypes'] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
    ? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const;
