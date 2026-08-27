-- ============================================================
-- 판토리 재고 관리 시스템 - Supabase(PostgreSQL) 스키마
-- ------------------------------------------------------------
-- 사용법: Supabase 프로젝트 대시보드 > SQL Editor 에 이 파일 내용을
-- 그대로 붙여넣고 실행(Run)하면 테이블 3개 + 기본 대분류 4개가 만들어집니다.
-- ============================================================

-- 대분류
create table if not exists categories (
  id bigint generated always as identity primary key,
  name text not null,
  created_at timestamptz not null default now()
);

-- 소분류 (대분류 삭제 시 하위 소분류도 함께 삭제됨: on delete cascade)
create table if not exists sub_categories (
  id bigint generated always as identity primary key,
  category_id bigint not null references categories(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);

-- 재고 기록
-- category_id / sub_category_id 가 나중에 삭제되어도 과거 기록의 이름은 남도록
-- category_name / item_name 을 함께 저장한다 (비정규화).
create table if not exists inventory_logs (
  id bigint generated always as identity primary key,
  category_id bigint references categories(id) on delete set null,
  category_name text not null,
  sub_category_id bigint references sub_categories(id) on delete set null,
  item_name text not null,
  qty text not null,
  memo text not null default '',
  author_name text not null default '',
  log_date date not null,
  created_at timestamptz not null default now()
);

create index if not exists inventory_logs_log_date_idx on inventory_logs (log_date);

-- ------------------------------------------------------------
-- Row Level Security
-- 이 앱은 로그인 기능이 없는 내부용 MVP이므로, 익명(anon) 키로
-- 모든 행을 읽고 쓸 수 있도록 허용합니다.
-- TODO(보안): 나중에 로그인을 추가하면 이 정책을 "auth.uid() 가 있을 때만
-- 허용"하는 식으로 좁혀야 합니다. 지금 상태로는 이 프로젝트의 URL과
-- anon key를 아는 사람은 누구나 데이터를 읽고 쓸 수 있습니다.
-- ------------------------------------------------------------
alter table categories enable row level security;
alter table sub_categories enable row level security;
alter table inventory_logs enable row level security;

create policy "anon full access" on categories for all using (true) with check (true);
create policy "anon full access" on sub_categories for all using (true) with check (true);
create policy "anon full access" on inventory_logs for all using (true) with check (true);

-- ------------------------------------------------------------
-- 기본 대분류 시드 데이터 (소분류/재고 기록은 앱 화면에서 직접 등록)
-- ------------------------------------------------------------
insert into categories (name)
select name from (values ('반찬류'), ('야채'), ('소스류'), ('건조식품')) as seed(name)
where not exists (select 1 from categories);
