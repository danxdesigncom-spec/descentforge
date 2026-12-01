-- Rodriguez Family pilot seed (from database/free-tree-family-schema.sql).
-- Run after the migrations. Then follow docs/SETUP.md to link the Owner.


-- =====================================================================
-- SEED: Rodriguez Family (pilot starting tree)
-- Birth dates left null on purpose: anyone with no birth date is treated as
-- under 18 for code viewers. Enter real birth dates for all four in the app
-- before sending the Family Code, or David and Selena will be hidden too.
-- =====================================================================
insert into public.trees (id, slug, name, root_mode)
values ('a0000000-0000-4000-8000-000000000001', 'rodriguez-' || substr(encode(gen_random_bytes(8), 'hex'), 1, 10), 'Rodriguez Family', 'auto');

insert into public.people (id, tree_id, first_name, last_name, sex) values
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'David',   'Rodriguez', 'male'),
  ('b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'Selena',  'Dominguez', 'female'),
  ('b0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000001', 'Onyx',    'Rodriguez', 'male'),
  ('b0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000001', 'Orianna', 'Rodriguez', 'female');

insert into public.partnerships (tree_id, person_a, person_b, type) values
  ('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', 'married');

insert into public.parent_child (tree_id, parent_id, child_id, link_type) values
  ('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000003', 'biological'),
  ('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000003', 'biological'),
  ('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000004', 'biological'),
  ('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000004', 'biological');

-- Root: Rodriguez line. 'auto' mode resolves to the oldest known couple in the
-- Owner's direct father's line; today that is David alone.
update public.trees set root_person_a = 'b0000000-0000-4000-8000-000000000001'
where id = 'a0000000-0000-4000-8000-000000000001';

-- After David signs up, link him as Owner (replace the email):
-- insert into public.tree_members (tree_id, user_id, role, linked_person_id)
-- select 'a0000000-0000-4000-8000-000000000001', u.id, 'owner', 'b0000000-0000-4000-8000-000000000001'
-- from auth.users u where u.email = '<DAVID_SIGN_IN_EMAIL>';
--
-- Selena joins as Editor through the in-app invite (editor_invites),
-- linked to person b0000000-0000-4000-8000-000000000002.
