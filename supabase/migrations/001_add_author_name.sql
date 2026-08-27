-- 재고 기록에 "작성자(등록한 사람 이름)" 컬럼 추가
-- 이미 schema.sql 을 실행해서 테이블이 만들어져 있는 Supabase 프로젝트라면
-- 이 파일 내용만 SQL Editor 에서 추가로 실행하면 됩니다.
alter table inventory_logs
  add column if not exists author_name text not null default '';
