-- Owner rule (Albert Hazan, 2026-12-09): "only Haiku 5.5 is allowed ... make sure
-- no one ever uses opus, sonnet or fable on the API."
-- DesignFlow's ruling-extract backup was Opus 5.5 and its direct-Anthropic pool
-- allowed Opus 5.5; both move to Haiku 5.5 only.

update core.ai_app_feature_assignment
   set fallback_model = 'anthropic-direct/claude-haiku-5-5'
 where app_slug = 'designflow'
   and feature_key = 'ruling-extract'
   and fallback_model ~* '^anthropic(-direct)?/claude-(opus|sonnet|fable)';

update core.ai_app_model_pool
   set allowed_model_ids = array(
         select m from unnest(allowed_model_ids) m
          where m !~* 'claude-(opus|sonnet|fable)')
 where provider_endpoint = 'anthropic-direct'
   and exists (select 1 from unnest(allowed_model_ids) m where m ~* 'claude-(opus|sonnet|fable)');
