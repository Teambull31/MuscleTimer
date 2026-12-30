-- Structure and rights of everything except muscletimer. Reads only. Same result before and after = nothing else was touched.
with lines as (
  select 'relations' as part, format('%s.%s %s rls=%s %s', n.nspname, c.relname, c.relkind, c.relrowsecurity, c.relacl) as line from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r','v','m','p','S','f')
  union all select 'columns', format('%s %s %s %s %s %s', a.attrelid::regclass, a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull, pg_get_expr(d.adbin, d.adrelid), a.attacl) from pg_attribute a join pg_class c on c.oid = a.attrelid and c.relkind in ('r','v','m','p','f') left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where a.attnum > 0 and not a.attisdropped
  union all select 'constraints', format('%s %s %s', conrelid::regclass, conname, pg_get_constraintdef(oid)) from pg_constraint
  union all select 'indexes', indexdef from pg_indexes
  union all select 'policies', p::text from pg_policies p
  union all select 'triggers', format('%s %s %s', tgrelid::regclass, pg_get_triggerdef(oid), tgenabled) from pg_trigger where not tgisinternal
  union all select 'functions', format('%s %s %s', p.oid::regprocedure, md5(p.prosrc), p.proacl) from pg_proc p
  union all select 'schemas', format('%s %s %s', nspname, nspowner::regrole, nspacl) from pg_namespace
  union all select 'default rights', format('%s %s %s %s', defaclrole::regrole, defaclnamespace, defaclobjtype, defaclacl) from pg_default_acl
  union all select 'roles', format('%s %s %s %s %s', r.rolname, r.rolsuper, r.rolbypassrls, r.rolcanlogin, r.rolconfig) from pg_roles r
  union all select 'extensions', format('%s %s', extname, extversion) from pg_extension
)
select part, count(*) as lines, md5(string_agg(line, E'\n' order by line)) as hash from lines
where line !~ 'muscletimer|pg_temp|pg_toast'
group by part order by part;
