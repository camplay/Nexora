-- AI phase F, part 2: an "AI step" inside automations.
--
-- A step {"type": "ai", "task": "summarize" | "qualify" | "follow_up" | "reply",
-- "instructions": "..."} asks AI to read the customer's record and suggest what to do. It never
-- acts directly: what it suggests goes into the AI action queue, so the business's AI
-- settings decide whether each action waits for approval, is only suggested, or runs.
-- Each run reserves the business's own credits first like every other AI request.

insert into public.ai_features (key, label, min_role, background_allowed, daily_limit) values
  ('automation_ai', 'AI step in automations', 'staff', true, 500);

-- Same as 20261209110000_automations.sql, plus the "ai" step.
create or replace function app.automation_steps_ok(p_steps jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(p_steps) = 'array'
     and jsonb_array_length(p_steps) between 1 and 20
     and not exists (
       select 1 from jsonb_array_elements(p_steps) s
       where jsonb_typeof(s) <> 'object'
          or not (s ->> 'type' = any (array['wait', 'text', 'task', 'tag', 'stage', 'ai']))
          or (s ->> 'type' = 'wait' and not coalesce((s ->> 'minutes') ~ '^\d{1,6}$' and (s ->> 'minutes')::int between 1 and 129600, false))
          or (s ->> 'type' = 'text' and not coalesce(char_length(trim(s ->> 'body')) between 1 and 640, false))
          or (s ->> 'type' = 'task' and not coalesce(char_length(trim(s ->> 'title')) between 1 and 200, false))
          or (s ->> 'type' = 'tag' and not coalesce(char_length(trim(s ->> 'tag')) between 1 and 40, false))
          or (s ->> 'type' = 'stage' and not coalesce((s ->> 'stage_id') ~ '^[0-9a-f-]{36}$', false))
          or (s ->> 'type' = 'ai' and not (
                coalesce(s ->> 'task' = any (array['summarize', 'qualify', 'follow_up', 'reply']), false)
                and coalesce(char_length(s ->> 'instructions'), 0) <= 300)))
$$;
