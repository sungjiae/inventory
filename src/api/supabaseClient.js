import { createClient } from '@supabase/supabase-js'

/**
 * Supabase 프로젝트 URL / anon key.
 * Vite 는 VITE_ 로 시작하는 환경변수만 브라우저 코드에 노출시킨다.
 * 프로젝트 루트의 .env 파일에 아래 두 값을 채워 넣어야 한다.
 *   VITE_SUPABASE_URL=https://xxxxxxxx.supabase.co
 *   VITE_SUPABASE_ANON_KEY=eyJhbGciOi...
 * (Supabase 대시보드 > Project Settings > API 에서 확인 가능)
 */
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey)

if (!isSupabaseConfigured) {
  console.error(
    '[Supabase] .env 파일에 VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY 가 설정되지 않았습니다.'
  )
}

// .env 가 없거나 값이 비어있으면 createClient() 가 여기서 바로 예외를 던져서
// 화면 전체가 하얗게 죽어버린다 (App.vue 의 try/catch 까지 가지도 못함).
// 대신 형식만 유효한 더미 값을 넣어 앱은 정상적으로 뜨게 하고,
// 실제 요청이 실패할 때 App.vue 의 onMounted 에서 친절한 에러 메시지를 보여주게 한다.
export const supabase = createClient(
  isSupabaseConfigured ? supabaseUrl : 'https://placeholder.supabase.co',
  isSupabaseConfigured ? supabaseAnonKey : 'placeholder-anon-key'
)
