-- The hidden bonus is revealed to the rider only once the coach has confirmed the goal.
create or replace function private.year_goals_payload(p_athlete_id uuid, p_year integer, p_for_coach boolean)
returns jsonb language sql stable set search_path to '' as $$
  select jsonb_build_object(
    'year', p_year,
    'goals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id, 'horizon', g.horizon, 'title', g.title, 'detail', g.detail, 'due_on', g.due_on,
        'dream', g.dream, 'minimum', g.minimum, 'process', g.process, 'obstacle', g.obstacle, 'plan', g.plan,
        'event_id', g.event_id, 'event_title', (select e.title from public.dashboard_items e where e.id = g.event_id),
        'event_at', (select e.due_at from public.dashboard_items e where e.id = g.event_id),
        'completed_at', g.completed_at, 'created_at', g.created_at, 'level_hit', g.level_hit,
        'proof_kind', g.proof_kind, 'proof_request_id', g.proof_request_id, 'proof_note', g.proof_note,
        'proof_confirmed_at', g.proof_confirmed_at,
        'points', case when p_for_coach or g.proof_confirmed_at is not null then g.points_awarded else null end
      ) order by case g.horizon when '12m' then 1 when '6m' then 2 else 3 end, g.created_at, g.id)
      from public.rider_year_goals g where g.athlete_id = p_athlete_id and g.goal_year = p_year
    ), '[]'::jsonb),
    'coach_note', coalesce((select n.note from public.rider_year_goal_notes n where n.athlete_id = p_athlete_id and n.goal_year = p_year), ''),
    'ratings', private.year_goal_ratings(p_athlete_id, p_year),
    'events', private.year_goal_events()
  );
$$;
