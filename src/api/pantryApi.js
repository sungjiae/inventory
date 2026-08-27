import { supabase } from './supabaseClient'

/**
 * ============================================================
 * 판토리 재고 관리 - Supabase API
 * ------------------------------------------------------------
 * src/mock/pantryMockApi.js(localStorage 버전)를 대체하는 실제 DB 연동
 * 계층입니다. 각 함수 하나가 실제 REST API 엔드포인트 하나라고 생각하면
 * 됩니다 (Supabase가 테이블마다 자동으로 REST API를 만들어주기 때문에
 * 직접 서버 코드를 작성할 필요는 없습니다).
 *
 * DB 스키마: supabase/schema.sql 참고 (categories, sub_categories,
 * inventory_logs 3개 테이블)
 * ============================================================
 */

/** DB row(snake_case) -> 화면에서 쓰는 log 객체(camelCase) 로 변환 */
function mapLogRow(row) {
  return {
    id: row.id,
    categoryId: row.category_id,
    categoryName: row.category_name,
    itemId: row.sub_category_id,
    itemName: row.item_name,
    qty: row.qty,
    memo: row.memo ?? '',
    authorName: row.author_name ?? '',
    date: row.log_date,
    createdAt: new Date(row.created_at).getTime(),
  }
}

/** 대분류 > 소분류 트리 조회 */
export async function fetchCategories() {
  const { data, error } = await supabase
    .from('categories')
    .select('id, name, sub_categories(id, name)')
    .order('id', { ascending: true })
  if (error) throw error

  return (data ?? []).map((cat) => ({
    id: cat.id,
    name: cat.name,
    subCategories: (cat.sub_categories ?? []).map((sub) => ({ id: sub.id, name: sub.name })),
  }))
}

/** 대분류 추가 */
export async function addCategoryRemote(name) {
  const { data, error } = await supabase
    .from('categories')
    .insert({ name })
    .select('id, name')
    .single()
  if (error) throw error
  return data
}

/** 대분류 삭제 (하위 소분류는 DB의 on delete cascade 로 함께 삭제됨) */
export async function deleteCategoryRemote(id) {
  const { error } = await supabase.from('categories').delete().eq('id', id)
  if (error) throw error
}

/** 소분류 추가 */
export async function addSubCategoryRemote(categoryId, name) {
  const { data, error } = await supabase
    .from('sub_categories')
    .insert({ category_id: categoryId, name })
    .select('id, name')
    .single()
  if (error) throw error
  return data
}

/** 소분류 삭제 */
export async function deleteSubCategoryRemote(id) {
  const { error } = await supabase.from('sub_categories').delete().eq('id', id)
  if (error) throw error
}

/** 재고 기록 전체 조회 (최신 등록순) */
export async function fetchLogs() {
  const { data, error } = await supabase
    .from('inventory_logs')
    .select('*')
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []).map(mapLogRow)
}

/** 재고 기록 추가 */
export async function addLogRemote({
  categoryId,
  categoryName,
  subCategoryId,
  itemName,
  qty,
  memo,
  authorName,
  date,
}) {
  const { data, error } = await supabase
    .from('inventory_logs')
    .insert({
      category_id: categoryId,
      category_name: categoryName,
      sub_category_id: subCategoryId,
      item_name: itemName,
      qty,
      memo,
      author_name: authorName,
      log_date: date,
    })
    .select('*')
    .single()
  if (error) throw error
  return mapLogRow(data)
}

/** 재고 기록 수정 (수량/메모만) */
export async function updateLogRemote(id, { qty, memo }) {
  const { data, error } = await supabase
    .from('inventory_logs')
    .update({ qty, memo })
    .eq('id', id)
    .select('*')
    .single()
  if (error) throw error
  return mapLogRow(data)
}

/** 재고 기록 삭제 */
export async function deleteLogRemote(id) {
  const { error } = await supabase.from('inventory_logs').delete().eq('id', id)
  if (error) throw error
}
