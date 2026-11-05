// Fake data for the UI mockup. Shapes match the Go API; ids are random UUIDs.
import { CATEGORY_COLORS } from '@/lib/colors'
import type { Category, Notebook, Transaction, TxType } from '@/types'

const USER_ID = '01900000-0000-7000-8000-000000000001'
const now = new Date()

function iso(d: Date) {
  return d.toISOString()
}

export const notebooks: Notebook[] = ['Daily', 'Trip เชียงใหม่', 'Side project'].map((name, i) => ({
  id: crypto.randomUUID(),
  user_id: USER_ID,
  name,
  is_delete: false,
  created_at: iso(new Date(now.getTime() - (90 - i) * 86_400_000)),
  updated_at: iso(now),
}))

const categoryDefs: [string, TxType][] = [
  ['transportation fee', 'expense'],
  ['things', 'expense'],
  ['food', 'expense'],
  ['travel', 'expense'],
  ['bills', 'expense'],
  ['salary', 'income'],
  ['freelance', 'income'],
  ['gift', 'income'],
]

export const categories: Category[] = categoryDefs.map(([name, type], i) => ({
  id: crypto.randomUUID(),
  user_id: USER_ID,
  name,
  type,
  main_color: CATEGORY_COLORS[i % CATEGORY_COLORS.length].main,
  highlight_color: CATEGORY_COLORS[i % CATEGORY_COLORS.length].highlight,
  is_delete: false,
  created_at: iso(now),
}))

const expenseTopics = ['ข้าวมันไก่', 'BTS', 'กาแฟ', 'Grab', 'ค่าไฟ', 'สบู่ ยาสีฟัน', 'ตั๋วเครื่องบิน', 'ข้าวเย็น']
const incomeTopics = ['เงินเดือน', 'งานเว็บลูกค้า', 'แม่ให้']

// Deterministic pseudo-random so the list looks the same on every reload.
let seed = 42
function rand(n: number) {
  seed = (seed * 1103515245 + 12345) % 2 ** 31
  return seed % n
}

export const transactions: Transaction[] = notebooks.flatMap((nb, nbIndex) => {
  const count = nbIndex === 0 ? 70 : 25
  return Array.from({ length: count }, (_, i): Transaction => {
    const isIncome = rand(6) === 0
    const type: TxType = isIncome ? 'income' : 'expense'
    const pool = categories.filter((c) => c.type === type)
    const cat = rand(5) === 0 ? null : pool[rand(pool.length)]
    const at = new Date(now.getTime() - i * 26 * 3_600_000 - rand(3_600_000))
    return {
      id: crypto.randomUUID(),
      notebook_id: nb.id,
      category_id: cat?.id ?? null,
      type,
      topic: (isIncome ? incomeTopics : expenseTopics)[rand(isIncome ? 3 : 8)],
      detail: rand(3) === 0 ? 'จ่ายด้วยบัตร' : null,
      amount: isIncome ? (rand(40) + 5) * 100_000 : (rand(900) + 20) * 100 + rand(2) * 50,
      occurred_at: iso(at),
      source: 'manual',
      is_delete: false,
      created_at: iso(at),
      updated_at: iso(at),
    }
  })
})
