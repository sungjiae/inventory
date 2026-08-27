<script setup>
import { ref, reactive, computed, watch, onMounted } from 'vue'
import {
  fetchCategories,
  fetchLogs,
  addCategoryRemote,
  deleteCategoryRemote,
  addSubCategoryRemote,
  deleteSubCategoryRemote,
  addLogRemote,
  updateLogRemote,
  deleteLogRemote,
} from './api/pantryApi'

/** 오늘 날짜를 YYYY-MM-DD 문자열로 반환 */
function todayStr() {
  const d = new Date()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

/** 등록 시각을 "오후 3:24" 형태로 표시 */
function formatTime(timestamp) {
  return new Date(timestamp).toLocaleTimeString('ko-KR', {
    hour: '2-digit',
    minute: '2-digit',
  })
}

const today = todayStr()

// 마지막으로 입력한 작성자 이름을 기억해뒀다가 다음 등록 때 자동으로 채워준다.
// 로그인 기능은 없지만, 매번 이름을 새로 입력하지 않아도 되게 하기 위한 간단한 편의 기능.
const LAST_AUTHOR_STORAGE_KEY = 'pantry_last_author_name'
const lastAuthorName = ref(localStorage.getItem(LAST_AUTHOR_STORAGE_KEY) ?? '')

// ------------------------------------------------------------
// 데이터 로딩 (src/api/pantryApi.js 를 통해서만 Supabase에 접근한다)
// localStorage 버전과 달리 각 등록/수정/삭제 동작이 곧바로 DB에 반영되는
// 실제 API 호출이므로, 배열 전체를 통째로 저장하는 watch 는 더 이상 필요 없다.
// ------------------------------------------------------------
const categories = reactive([])
const inventoryLogs = reactive([])
const isLoading = ref(true)
const loadError = ref('')

onMounted(async () => {
  try {
    const [loadedCategories, loadedLogs] = await Promise.all([fetchCategories(), fetchLogs()])
    categories.push(...loadedCategories)
    inventoryLogs.push(...loadedLogs)
    selectedCategoryId.value = categories[0]?.id ?? null
  } catch (e) {
    console.error(e)
    loadError.value =
      '데이터를 불러오지 못했습니다. .env 의 Supabase 설정과 supabase/schema.sql 적용 여부를 확인해주세요.'
  } finally {
    isLoading.value = false
  }
})

// ------------------------------------------------------------
// 화면 전환 상태
// currentTab: 하단 탭('main' | 'admin')
// selectedDate: 값이 있으면 "날짜 상세" 페이지, null 이면 메인(날짜 요약) 화면
// showRegisterPage: 재고 등록 페이지(전체 화면) 표시 여부
// activeView 하나로 합쳐서 템플릿에서는 이것만 보고 분기한다.
// TODO(확장): 화면/흐름이 더 늘어나면 vue-router 도입 검토
// ------------------------------------------------------------
const currentTab = ref('main') // 'main' | 'admin'
const selectedDate = ref(null)
const showRegisterPage = ref(false)

const activeView = computed(() => {
  if (showRegisterPage.value) return 'register'
  if (selectedDate.value) return 'dateDetail'
  return currentTab.value // 'main' | 'admin'
})

// ------------------------------------------------------------
// 메인 화면 - 날짜별 요약 카드 + 날짜 검색
// 카드 하나 = 하루치 기록. 날짜, 건수, 마지막 등록 시간만 보여주고
// 클릭하면 그 날짜의 개별 기록 목록(날짜 상세 페이지)으로 이동한다.
// searchDate 가 비어있으면 전체 날짜를, 값이 있으면 해당 날짜만 보여준다.
// ------------------------------------------------------------
const searchDate = ref('')

const filteredLogs = computed(() =>
  searchDate.value ? inventoryLogs.filter((log) => log.date === searchDate.value) : inventoryLogs
)

// 날짜별로 그룹핑 -> 최신 날짜가 위로, 같은 날짜 안에서는 최신 등록이 위로
const groupedLogs = computed(() => {
  const groups = {}
  filteredLogs.value.forEach((log) => {
    if (!groups[log.date]) groups[log.date] = []
    groups[log.date].push(log)
  })
  return Object.keys(groups)
    .sort((a, b) => (a < b ? 1 : -1))
    .map((date) => ({
      date,
      logs: groups[date].sort((a, b) => b.createdAt - a.createdAt),
    }))
})

function openDateDetail(date) {
  selectedDate.value = date
}

function closeDateDetail() {
  selectedDate.value = null
}

// 날짜 상세 페이지에 보여줄 해당 날짜의 개별 기록 (최신 등록이 위로)
const selectedDateLogs = computed(() => {
  if (!selectedDate.value) return []
  return inventoryLogs
    .filter((log) => log.date === selectedDate.value)
    .sort((a, b) => b.createdAt - a.createdAt)
})

/** 재고 기록 삭제 */
async function removeLog(id) {
  if (!confirm('이 재고 기록을 삭제하시겠습니까?')) return
  try {
    await deleteLogRemote(id)
    const idx = inventoryLogs.findIndex((log) => log.id === id)
    if (idx !== -1) inventoryLogs.splice(idx, 1)
  } catch (e) {
    alert('삭제에 실패했습니다: ' + e.message)
  }
}

// ------------------------------------------------------------
// 재고 관리 등록 페이지 (전체 화면, 여러 건 연속 등록)
// 대분류 -> 소분류 순 동적 드롭다운. 수량은 "5kg", "10단", "3개"처럼
// 단위가 함께 들어갈 수 있어 숫자가 아닌 자유 텍스트(text)로 입력받는다.
// "추가"를 누르면 바로 오늘 날짜로 저장되고, 폼은 초기화되어 이어서
// 다음 항목을 등록할 수 있다 (대분류/소분류는 유지 - 같은 분류를 연달아
// 등록하는 경우가 많아서 매번 다시 고르지 않아도 되게 함).
// ------------------------------------------------------------
const form = reactive({
  categoryId: '',
  subCategoryId: '',
  qty: '',
  memo: '',
  authorName: '',
})

// 선택된 대분류에 속한 소분류 목록
const availableSubCategories = computed(() => {
  const category = categories.find((c) => c.id === Number(form.categoryId))
  return category ? category.subCategories : []
})

// 대분류 선택이 바뀌면 소분류 선택을 초기화 (종속 관계 유지)
watch(
  () => form.categoryId,
  () => {
    form.subCategoryId = ''
  }
)

function resetForm() {
  form.categoryId = ''
  form.subCategoryId = ''
  form.qty = ''
  form.memo = ''
  form.authorName = lastAuthorName.value
}

function openRegisterPage() {
  resetForm()
  showRegisterPage.value = true
}

function closeRegisterPage() {
  showRegisterPage.value = false
  // 다른 날짜를 검색 중이었어도, 방금 등록한 오늘자 기록이 바로 보이도록 필터 해제
  searchDate.value = ''
}

// 등록 페이지에서 "오늘 등록한 목록"으로 바로 보여줄 오늘자 기록 (최신순)
const todayRegisteredLogs = computed(() =>
  inventoryLogs.filter((log) => log.date === today).sort((a, b) => b.createdAt - a.createdAt)
)

/**
 * "추가" 버튼 클릭 핸들러 - 누를 때마다 한 건씩 DB에 저장하고 폼을 이어서 채울 수 있게 한다.
 */
async function addInventoryEntry() {
  if (!form.categoryId || !form.subCategoryId || !form.qty.trim() || !form.authorName.trim()) {
    alert('작성자, 대분류, 소분류, 수량을 모두 입력해주세요.')
    return
  }
  const selectedCategoryOfForm = categories.find((c) => c.id === Number(form.categoryId))
  const selectedSubCategory = availableSubCategories.value.find(
    (s) => s.id === Number(form.subCategoryId)
  )
  if (!selectedCategoryOfForm || !selectedSubCategory) return

  const authorName = form.authorName.trim()

  try {
    const newLog = await addLogRemote({
      categoryId: selectedCategoryOfForm.id,
      categoryName: selectedCategoryOfForm.name,
      subCategoryId: selectedSubCategory.id,
      itemName: selectedSubCategory.name,
      qty: form.qty.trim(),
      memo: form.memo,
      authorName,
      date: today,
    })
    inventoryLogs.unshift(newLog)

    // 다음 등록을 위해 이름은 기억해두고, 수량/메모만 비운다
    // (대분류·소분류도 유지 -> 같은 분류를 이어서 빠르게 등록 가능)
    lastAuthorName.value = authorName
    localStorage.setItem(LAST_AUTHOR_STORAGE_KEY, authorName)
    form.qty = ''
    form.memo = ''
  } catch (e) {
    alert('등록에 실패했습니다: ' + e.message)
  }
}

// ------------------------------------------------------------
// 재고 기록 상세 보기 & 수정 모달
// 목록의 카드를 클릭하면 해당 기록(원본 reactive 객체 참조)을 selectedLog 에 담는다.
// 그대로 참조를 들고 있기 때문에 수정 시 inventoryLogs 배열도 함께 갱신된다.
// ------------------------------------------------------------
const selectedLog = ref(null)
const isEditingDetail = ref(false)
const editForm = reactive({ qty: '', memo: '' })

function openDetail(log) {
  selectedLog.value = log
  isEditingDetail.value = false
}

function closeDetail() {
  selectedLog.value = null
  isEditingDetail.value = false
}

function startEditDetail() {
  if (!selectedLog.value) return
  editForm.qty = selectedLog.value.qty
  editForm.memo = selectedLog.value.memo
  isEditingDetail.value = true
}

function cancelEditDetail() {
  isEditingDetail.value = false
}

/** 상세 모달에서 수량/메모 수정 저장 */
async function saveEditDetail() {
  if (!editForm.qty.trim()) {
    alert('수량을 입력해주세요.')
    return
  }
  try {
    const updated = await updateLogRemote(selectedLog.value.id, {
      qty: editForm.qty.trim(),
      memo: editForm.memo,
    })
    selectedLog.value.qty = updated.qty
    selectedLog.value.memo = updated.memo
    isEditingDetail.value = false
  } catch (e) {
    alert('수정에 실패했습니다: ' + e.message)
  }
}

async function deleteSelectedLog() {
  if (!selectedLog.value) return
  const idToDelete = selectedLog.value.id
  await removeLog(idToDelete)
  // removeLog 가 confirm 취소 등으로 실제 삭제하지 않았을 수도 있으니 반영 여부를 확인 후 닫는다
  if (!inventoryLogs.some((log) => log.id === idToDelete)) {
    closeDetail()
  }
}

// ------------------------------------------------------------
// 관리자 화면 - 대분류 / 소분류 등록 · 추가 · 삭제
// 대분류를 선택하면 해당 소분류 목록이 아래 섹션에 노출된다.
// ------------------------------------------------------------
const selectedCategoryId = ref(null)

const selectedCategory = computed(
  () => categories.find((c) => c.id === selectedCategoryId.value) || null
)
const selectedSubCategoryList = computed(() =>
  selectedCategory.value ? selectedCategory.value.subCategories : []
)

function selectCategory(id) {
  selectedCategoryId.value = id
}

const newCategoryName = ref('')
const newSubCategoryName = ref('')

/** 대분류 추가 */
async function addCategory() {
  const name = newCategoryName.value.trim()
  if (!name) return
  try {
    const created = await addCategoryRemote(name)
    const newCategory = { id: created.id, name: created.name, subCategories: [] }
    categories.push(newCategory)
    newCategoryName.value = ''
    selectCategory(newCategory.id)
  } catch (e) {
    alert('대분류 등록에 실패했습니다: ' + e.message)
  }
}

/** 대분류 삭제 (하위 소분류는 DB의 on delete cascade 로 함께 삭제됨) */
async function removeCategory(id) {
  if (!confirm('대분류를 삭제하면 하위 소분류가 모두 삭제됩니다. 삭제하시겠습니까?')) return
  try {
    await deleteCategoryRemote(id)
    const idx = categories.findIndex((c) => c.id === id)
    if (idx !== -1) categories.splice(idx, 1)
    if (selectedCategoryId.value === id) {
      selectedCategoryId.value = categories[0]?.id ?? null
    }
  } catch (e) {
    alert('대분류 삭제에 실패했습니다: ' + e.message)
  }
}

/** 소분류 추가 */
async function addSubCategory() {
  if (!selectedCategory.value) return
  const name = newSubCategoryName.value.trim()
  if (!name) return
  try {
    const created = await addSubCategoryRemote(selectedCategory.value.id, name)
    selectedCategory.value.subCategories.push({ id: created.id, name: created.name })
    newSubCategoryName.value = ''
  } catch (e) {
    alert('소분류 등록에 실패했습니다: ' + e.message)
  }
}

/** 소분류 삭제 */
async function removeSubCategory(id) {
  if (!selectedCategory.value) return
  if (!confirm('소분류를 삭제하시겠습니까?')) return
  try {
    await deleteSubCategoryRemote(id)
    const idx = selectedCategory.value.subCategories.findIndex((s) => s.id === id)
    if (idx !== -1) selectedCategory.value.subCategories.splice(idx, 1)
  } catch (e) {
    alert('소분류 삭제에 실패했습니다: ' + e.message)
  }
}
</script>

<template>
  <div class="mx-auto flex min-h-screen w-full flex-col bg-gray-50">
    <!-- ============ Header ============ -->
    <header class="sticky top-0 z-10 bg-white px-5 pb-3 pt-5 shadow-sm">
      <h1 class="text-lg font-bold text-gray-900">판토리 재고 관리</h1>
      <p class="mt-0.5 text-sm text-gray-400">{{ today }}</p>
    </header>

    <!-- ============ 데이터 로딩 중 ============ -->
    <div v-if="isLoading" class="flex flex-1 items-center justify-center text-sm text-gray-400">
      불러오는 중...
    </div>

    <!-- ============ 로딩 실패 (Supabase 설정 확인 필요) ============ -->
    <div v-else-if="loadError" class="flex flex-1 items-center justify-center px-8 text-center">
      <p class="text-sm text-rose-500">{{ loadError }}</p>
    </div>

    <template v-else>
      <!-- ============ 재고 등록 페이지 (전체 화면, 여러 건 연속 등록) ============ -->
      <main v-if="activeView === 'register'" class="flex-1">
        <div class="flex items-center gap-2 border-b border-gray-100 bg-white px-5 py-4">
          <button type="button" class="text-xl text-gray-400" @click="closeRegisterPage">
            ←
          </button>
          <h2 class="text-base font-bold text-gray-900">재고 등록</h2>
        </div>

        <div class="px-5 py-4 pb-28">
          <form
            class="space-y-4 rounded-xl bg-white p-4 shadow-sm"
            @submit.prevent="addInventoryEntry"
          >
            <!-- 작성자 (여러 건 등록하는 동안 값이 유지됨) -->
            <div>
              <label class="mb-1 block text-xs font-medium text-gray-500">작성자</label>
              <input
                v-model="form.authorName"
                type="text"
                placeholder="이름을 입력하세요"
                class="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm focus:border-indigo-400 focus:outline-none"
              />
            </div>

            <!-- 대분류 선택 -->
            <div>
              <label class="mb-1 block text-xs font-medium text-gray-500">대분류 선택</label>
              <select
                v-model="form.categoryId"
                class="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm focus:border-indigo-400 focus:outline-none"
              >
                <option value="" disabled>대분류를 선택하세요</option>
                <option v-for="cat in categories" :key="cat.id" :value="cat.id">
                  {{ cat.name }}
                </option>
              </select>
            </div>

            <!-- 소분류 선택 (대분류 선택 후 활성화) -->
            <div>
              <label class="mb-1 block text-xs font-medium text-gray-500">소분류 선택</label>
              <select
                v-model="form.subCategoryId"
                :disabled="!form.categoryId"
                class="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm focus:border-indigo-400 focus:outline-none disabled:bg-gray-50 disabled:text-gray-300"
              >
                <option value="" disabled>소분류를 선택하세요</option>
                <option v-for="sub in availableSubCategories" :key="sub.id" :value="sub.id">
                  {{ sub.name }}
                </option>
              </select>
            </div>

            <!-- 수량 입력 (단위 포함 자유 텍스트: 5kg, 10단, 3개 등) -->
            <div>
              <label class="mb-1 block text-xs font-medium text-gray-500">수량</label>
              <input
                v-model="form.qty"
                type="text"
                placeholder="예: 5kg, 10단, 3개"
                class="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm focus:border-indigo-400 focus:outline-none"
              />
            </div>

            <!-- 메모 -->
            <div>
              <label class="mb-1 block text-xs font-medium text-gray-500">메모</label>
              <textarea
                v-model="form.memo"
                rows="2"
                placeholder="메모 (선택)"
                class="w-full resize-none rounded-lg border border-gray-200 px-3 py-2.5 text-sm focus:border-indigo-400 focus:outline-none"
              ></textarea>
            </div>

            <button
              type="submit"
              class="w-full rounded-lg bg-indigo-600 py-3 text-sm font-semibold text-white active:bg-indigo-700"
            >
              + 목록에 추가
            </button>
          </form>

          <!-- 오늘 등록한 목록: 계속 추가하면서 바로바로 확인/삭제 가능 -->
          <div class="mt-5">
            <h3 class="mb-2 text-sm font-semibold text-gray-500">
              오늘 등록한 목록 ({{ todayRegisteredLogs.length }}건)
            </h3>

            <ul v-if="todayRegisteredLogs.length" class="space-y-2">
              <li
                v-for="log in todayRegisteredLogs"
                :key="log.id"
                class="flex cursor-pointer items-center justify-between rounded-xl bg-white p-3.5 shadow-sm active:bg-gray-50"
                @click="openDetail(log)"
              >
                <div class="min-w-0">
                  <p class="truncate text-sm">
                    <span class="text-gray-400">{{ log.categoryName || '미분류' }}</span>
                    <span class="mx-1 text-gray-300">›</span>
                    <span class="font-medium text-gray-900">{{ log.itemName }}</span>
                  </p>
                  <p class="mt-0.5 text-xs text-gray-400">
                    {{ formatTime(log.createdAt) }}
                    <span v-if="log.authorName">· {{ log.authorName }}</span>
                  </p>
                </div>
                <div class="ml-3 flex shrink-0 items-center gap-2">
                  <span class="font-semibold text-gray-900">{{ log.qty }}</span>
                  <button
                    type="button"
                    class="rounded-md px-2 py-1 text-xs text-rose-500 active:bg-rose-50"
                    @click.stop="removeLog(log.id)"
                  >
                    삭제
                  </button>
                </div>
              </li>
            </ul>
            <p v-else class="text-sm text-gray-400">아직 등록한 항목이 없습니다.</p>
          </div>
        </div>

        <div class="fixed inset-x-0 bottom-0 border-t border-gray-100 bg-white p-4">
          <button
            type="button"
            class="mx-auto block w-full max-w-md rounded-lg bg-gray-900 py-3 text-sm font-semibold text-white active:bg-gray-800"
            @click="closeRegisterPage"
          >
            완료
          </button>
        </div>
      </main>

      <!-- ============ 날짜 상세 페이지: 특정 날짜의 개별 기록 목록 ============ -->
      <main v-else-if="activeView === 'dateDetail'" class="flex-1 px-5 py-4 pb-8">
        <div class="mb-4 flex items-center gap-2">
          <button type="button" class="text-xl text-gray-400" @click="closeDateDetail">
            ←
          </button>
          <h2 class="text-base font-bold text-gray-900">
            {{ selectedDate }}
            <span v-if="selectedDate === today" class="text-sm font-medium text-indigo-500"
              >(오늘)</span
            >
          </h2>
        </div>

        <p class="mb-3 text-sm font-semibold text-gray-500">
          재고 기록 ({{ selectedDateLogs.length }}건)
        </p>

        <ul v-if="selectedDateLogs.length" class="space-y-2">
          <li
            v-for="log in selectedDateLogs"
            :key="log.id"
            class="cursor-pointer rounded-xl bg-white p-4 shadow-sm active:bg-gray-50"
            @click="openDetail(log)"
          >
            <p class="truncate text-sm">
              <span class="text-gray-400">{{ log.categoryName || '미분류' }}</span>
              <span class="mx-1 text-gray-300">›</span>
              <span class="font-medium text-gray-900">{{ log.itemName }}</span>
            </p>
            <div class="mt-1.5 flex items-end justify-between">
              <p class="text-base font-semibold text-gray-900">{{ log.qty }}</p>
              <div class="flex items-center gap-2">
                <p class="text-xs text-gray-400">
                  {{ formatTime(log.createdAt) }}
                  <span v-if="log.authorName">· {{ log.authorName }}</span>
                </p>
                <button
                  type="button"
                  class="rounded-md px-2 py-1 text-xs text-rose-500 active:bg-rose-50"
                  @click.stop="removeLog(log.id)"
                >
                  삭제
                </button>
              </div>
            </div>
          </li>
        </ul>
        <div
          v-else
          class="flex flex-col items-center justify-center rounded-xl bg-white py-16 text-gray-400"
        >
          <p class="text-sm">이 날짜에 등록된 재고 기록이 없습니다.</p>
        </div>
      </main>

      <!-- ============ Main Tab: 날짜별 요약 카드 ============ -->
      <main v-else-if="activeView === 'main'" class="flex-1 px-5 py-4 pb-28">
        <!-- 날짜 검색 -->
        <div class="mb-4 flex items-center gap-2">
          <input
            v-model="searchDate"
            type="date"
            class="flex-1 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus:border-indigo-400 focus:outline-none"
          />
          <button
            v-if="searchDate"
            type="button"
            class="shrink-0 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-500 active:bg-gray-50"
            @click="searchDate = ''"
          >
            전체보기
          </button>
        </div>

        <ul v-if="groupedLogs.length" class="space-y-2">
          <li
            v-for="group in groupedLogs"
            :key="group.date"
            class="cursor-pointer rounded-xl bg-white p-4 shadow-sm active:bg-gray-50"
            @click="openDateDetail(group.date)"
          >
            <div class="flex items-center justify-between">
              <p class="text-base font-semibold text-gray-900">
                {{ group.date }}
                <span v-if="group.date === today" class="ml-1 text-xs font-medium text-indigo-500"
                  >(오늘)</span
                >
              </p>
              <span class="shrink-0 text-xs text-gray-400">{{ group.logs.length }}건</span>
            </div>
            <p class="mt-1 text-xs text-gray-400">
              마지막 등록 {{ formatTime(group.logs[0].createdAt) }}
            </p>
          </li>
        </ul>

        <div
          v-else
          class="flex flex-col items-center justify-center rounded-xl bg-white py-16 text-gray-400"
        >
          <p class="text-sm">
            {{ searchDate ? '해당 날짜에 등록된 재고 기록이 없습니다.' : '등록된 재고 기록이 없습니다.' }}
          </p>
          <p class="text-xs">우측 하단 + 버튼으로 등록해보세요.</p>
        </div>
      </main>

      <!-- ============ Admin Tab: 대분류 / 소분류 관리 ============ -->
      <main v-else class="flex-1 space-y-4 px-5 py-4 pb-28">
        <!-- 대분류 관리 -->
        <section class="rounded-xl bg-white p-4 shadow-sm">
          <h2 class="mb-3 text-sm font-semibold text-gray-700">
            대분류 관리 ({{ categories.length }})
          </h2>

          <form class="mb-4 flex gap-2" @submit.prevent="addCategory">
            <input
              v-model="newCategoryName"
              type="text"
              placeholder="새 대분류명 입력 (예: 반찬류)"
              class="flex-1 rounded-lg border border-gray-300 px-3 py-2.5 text-sm focus:border-indigo-400 focus:outline-none"
            />
            <button
              type="submit"
              class="shrink-0 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white active:bg-indigo-700"
            >
              등록
            </button>
          </form>

          <ul v-if="categories.length" class="flex flex-wrap gap-2">
            <li
              v-for="cat in categories"
              :key="cat.id"
              class="flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm"
              :class="
                cat.id === selectedCategoryId
                  ? 'border-indigo-600 bg-indigo-50 text-indigo-600'
                  : 'border-gray-200 text-gray-600'
              "
            >
              <button type="button" @click="selectCategory(cat.id)">{{ cat.name }}</button>
              <button
                type="button"
                class="text-gray-400 active:text-rose-500"
                @click="removeCategory(cat.id)"
              >
                ✕
              </button>
            </li>
          </ul>
          <p v-else class="text-sm text-gray-400">등록된 대분류가 없습니다.</p>
        </section>

        <!-- 소분류 관리 -->
        <section v-if="selectedCategory" class="rounded-xl bg-white p-4 shadow-sm">
          <h2 class="mb-3 text-sm font-semibold text-gray-700">
            소분류 관리 · {{ selectedCategory.name }} ({{ selectedSubCategoryList.length }})
          </h2>

          <form class="mb-4 flex gap-2" @submit.prevent="addSubCategory">
            <input
              v-model="newSubCategoryName"
              type="text"
              placeholder="새 소분류명 입력 (예: 김치)"
              class="flex-1 rounded-lg border border-gray-300 px-3 py-2.5 text-sm focus:border-indigo-400 focus:outline-none"
            />
            <button
              type="submit"
              class="shrink-0 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white active:bg-indigo-700"
            >
              등록
            </button>
          </form>

          <ul v-if="selectedSubCategoryList.length" class="space-y-2">
            <li
              v-for="sub in selectedSubCategoryList"
              :key="sub.id"
              class="flex items-center justify-between rounded-lg border border-gray-100 bg-gray-50 px-3.5 py-2.5"
            >
              <span class="text-sm text-gray-800">{{ sub.name }}</span>
              <button
                type="button"
                class="rounded-md px-2 py-1 text-xs text-rose-500 active:bg-rose-50"
                @click="removeSubCategory(sub.id)"
              >
                삭제
              </button>
            </li>
          </ul>
          <p v-else class="text-sm text-gray-400">등록된 소분류가 없습니다.</p>
        </section>
      </main>

      <!-- ============ Floating Action Button (등록 페이지 진입) - 메인 화면에서만 노출 ============ -->
      <button
        v-if="activeView === 'main'"
        class="fixed bottom-24 right-5 z-20 flex h-14 w-14 items-center justify-center rounded-full bg-indigo-600 text-2xl text-white shadow-lg active:bg-indigo-700"
        style="max-width: 28rem"
        @click="openRegisterPage"
      >
        +
      </button>

      <!-- ============ Bottom Tab Bar - 등록/날짜상세 페이지에서는 숨김 ============ -->
      <nav
        v-if="activeView === 'main' || activeView === 'admin'"
        class="fixed bottom-0 z-10 flex w-full border-t border-gray-200 bg-white"
      >
        <button
          class="flex-1 py-3 text-sm font-medium"
          :class="currentTab === 'main' ? 'text-indigo-600' : 'text-gray-400'"
          @click="currentTab = 'main'"
        >
          재고 목록
        </button>
        <button
          class="flex-1 py-3 text-sm font-medium"
          :class="currentTab === 'admin' ? 'text-indigo-600' : 'text-gray-400'"
          @click="currentTab = 'admin'"
        >
          관리자 설정
        </button>
      </nav>

      <!-- ============ 재고 관리 상세 보기 / 수정 모달 ============ -->
      <div
        v-if="selectedLog"
        class="fixed inset-0 z-30 flex items-end justify-center bg-black/40"
        @click.self="closeDetail"
      >
        <div class="w-full max-w-md rounded-t-2xl bg-white p-5 pb-8">
          <div class="mb-4 flex items-center justify-between">
            <h3 class="text-base font-bold text-gray-900">
              {{ isEditingDetail ? '재고 기록 수정' : '재고 관리 상세' }}
            </h3>
            <button class="text-gray-400" @click="closeDetail">✕</button>
          </div>

          <!-- 조회 모드 -->
          <div v-if="!isEditingDetail" class="space-y-4">
            <div>
              <p class="text-xs text-gray-400">분류</p>
              <p class="mt-0.5 text-sm text-gray-900">
                {{ selectedLog.categoryName || '미분류' }}
                <span class="text-gray-300">›</span>
                {{ selectedLog.itemName }}
              </p>
            </div>

            <div class="flex flex-wrap gap-x-6 gap-y-3">
              <div>
                <p class="text-xs text-gray-400">수량</p>
                <p class="mt-0.5 text-base font-semibold text-gray-900">{{ selectedLog.qty }}</p>
              </div>
              <div>
                <p class="text-xs text-gray-400">작성자</p>
                <p class="mt-0.5 text-sm text-gray-700">{{ selectedLog.authorName || '미상' }}</p>
              </div>
              <div>
                <p class="text-xs text-gray-400">등록 일시</p>
                <p class="mt-0.5 text-sm text-gray-700">
                  {{ selectedLog.date }} {{ formatTime(selectedLog.createdAt) }}
                </p>
              </div>
            </div>

            <div>
              <p class="text-xs text-gray-400">메모</p>
              <p class="mt-0.5 whitespace-pre-wrap text-sm text-gray-700">
                {{ selectedLog.memo || '메모가 없습니다.' }}
              </p>
            </div>

            <div class="flex gap-2 pt-2">
              <button
                type="button"
                class="flex-1 rounded-lg border border-gray-200 py-2.5 text-sm font-medium text-gray-700 active:bg-gray-50"
                @click="startEditDetail"
              >
                수정
              </button>
              <button
                type="button"
                class="flex-1 rounded-lg border border-rose-200 py-2.5 text-sm font-medium text-rose-500 active:bg-rose-50"
                @click="deleteSelectedLog"
              >
                삭제
              </button>
            </div>
          </div>

          <!-- 수정 모드: 수량 / 메모만 수정 가능 -->
          <form v-else class="space-y-4" @submit.prevent="saveEditDetail">
            <p class="text-sm text-gray-500">
              {{ selectedLog.categoryName || '미분류' }}
              <span class="text-gray-300">›</span>
              {{ selectedLog.itemName }}
            </p>

            <div>
              <label class="mb-1 block text-xs font-medium text-gray-500">수량</label>
              <input
                v-model="editForm.qty"
                type="text"
                placeholder="예: 5kg, 10단, 3개"
                class="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm focus:border-indigo-400 focus:outline-none"
              />
            </div>

            <div>
              <label class="mb-1 block text-xs font-medium text-gray-500">메모</label>
              <textarea
                v-model="editForm.memo"
                rows="2"
                placeholder="메모 (선택)"
                class="w-full resize-none rounded-lg border border-gray-200 px-3 py-2.5 text-sm focus:border-indigo-400 focus:outline-none"
              ></textarea>
            </div>

            <div class="flex gap-2 pt-2">
              <button
                type="button"
                class="flex-1 rounded-lg border border-gray-200 py-2.5 text-sm font-medium text-gray-700 active:bg-gray-50"
                @click="cancelEditDetail"
              >
                취소
              </button>
              <button
                type="submit"
                class="flex-1 rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white active:bg-indigo-700"
              >
                저장
              </button>
            </div>
          </form>
        </div>
      </div>
    </template>
  </div>
</template>
