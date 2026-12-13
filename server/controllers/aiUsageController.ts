// Laporan pemakaian AI Content Studio untuk Admin Sistem dan Superadmin:
// token Claude, gambar/video fal, dan biaya (hitungan aplikasi dari harga resmi × kurs di Konfigurasi).
// Tagihan resmi tetap di console.anthropic.com dan fal.ai.
import { sql } from "drizzle-orm";
import { db } from "../db";
import { successResponse, errorResponse } from "../utils/response";
import { aiConfigured } from "../lib/studio-ai";
import { falConfigured } from "../lib/studio-media";

const rowsOf = <T>(r: any): T[] => (r?.rows ?? r) as T[];
const run = async <T>(q: ReturnType<typeof sql>): Promise<T[]> => rowsOf<T>(await db.execute(q));
const n = (v: unknown) => Number(v ?? 0);

export const PERIOD_DAYS = [7, 30, 90, 365] as const;

export const getAiUsage = async (req: any, res: any) => {
  try {
    const days = PERIOD_DAYS.includes(Number(req.query.days) as (typeof PERIOD_DAYS)[number]) ? Number(req.query.days) : 30;
    const since = sql`now() - make_interval(days => ${days})`;
    const [tot] = await run<any>(sql`
      select count(*) as requests, count(*) filter (where ok) as ok_count, count(*) filter (where not ok) as failed,
             coalesce(sum(prompt_tokens), 0) as prompt_tokens, coalesce(sum(completion_tokens), 0) as completion_tokens,
             coalesce(sum(cost_rp), 0) as cost_rp, count(distinct user_id) as creators
        from academy.studio_ai_usage where created_at >= ${since}`);
    const [all] = await run<any>(sql`
      select coalesce(sum(cost_rp), 0) as cost_rp, coalesce(sum(prompt_tokens), 0) as prompt_tokens, coalesce(sum(completion_tokens), 0) as completion_tokens
        from academy.studio_ai_usage`);
    const byModel = await run<any>(sql`
      select coalesce(model, '-') as model, count(*) as requests, coalesce(sum(prompt_tokens), 0) as prompt_tokens,
             coalesce(sum(completion_tokens), 0) as completion_tokens, coalesce(sum(cost_rp), 0) as cost_rp, coalesce(sum(units), 0) as units
        from academy.studio_ai_usage where created_at >= ${since} group by 1 order by cost_rp desc`);
    const byTask = await run<any>(sql`
      select task, count(*) as requests, count(*) filter (where not ok) as failed, coalesce(sum(prompt_tokens), 0) as prompt_tokens,
             coalesce(sum(completion_tokens), 0) as completion_tokens, coalesce(sum(cost_rp), 0) as cost_rp
        from academy.studio_ai_usage where created_at >= ${since} group by 1 order by cost_rp desc`);
    const daily = await run<any>(sql`
      select to_char(((created_at at time zone 'UTC') at time zone 'Asia/Jakarta')::date, 'YYYY-MM-DD') as day, count(*) as requests,
             coalesce(sum(prompt_tokens), 0) + coalesce(sum(completion_tokens), 0) as tokens, coalesce(sum(cost_rp), 0) as cost_rp
        from academy.studio_ai_usage where created_at >= ${since} group by 1 order by 1`);
    const creators = await run<any>(sql`
      with spent as (
        select user_id, coalesce(sum(cost_rp) filter (where task <> 'VIDEO' and ok), 0) as spent_rp
          from academy.studio_ai_usage group by 1
      ), granted as (
        select user_id, coalesce(sum(ai_budget_rp), 0) as budget_rp from academy.studio_rentals group by 1
      ), period as (
        select user_id, count(*) as requests, coalesce(sum(prompt_tokens), 0) + coalesce(sum(completion_tokens), 0) as tokens, coalesce(sum(cost_rp), 0) as cost_rp
          from academy.studio_ai_usage where created_at >= ${since} group by 1
      )
      select u.name, p.requests, p.tokens, p.cost_rp, coalesce(g.budget_rp, 0) as budget_rp, coalesce(s.spent_rp, 0) as spent_rp
        from period p join academy.users u on u.id = p.user_id
        left join granted g on g.user_id = p.user_id left join spent s on s.user_id = p.user_id
       order by p.cost_rp desc limit 20`);
    const [lapak] = await run<any>(sql`
      select (select coalesce(sum(ai_budget_rp), 0) from academy.studio_rentals) as budget_rp,
             (select coalesce(sum(cost_rp), 0) from academy.studio_ai_usage where task <> 'VIDEO' and ok) as spent_rp`);
    const recent = await run<any>(sql`
      select a.created_at, u.name, a.task, a.model, a.ok, a.prompt_tokens, a.completion_tokens, a.cost_rp, a.units
        from academy.studio_ai_usage a join academy.users u on u.id = a.user_id order by a.created_at desc limit 30`);
    successResponse(res, {
      days,
      ready: { claude: aiConfigured(), fal: falConfigured() },
      totals: {
        requests: n(tot?.requests), ok: n(tot?.ok_count), failed: n(tot?.failed), creators: n(tot?.creators),
        promptTokens: n(tot?.prompt_tokens), completionTokens: n(tot?.completion_tokens), costRp: n(tot?.cost_rp),
      },
      allTime: { costRp: n(all?.cost_rp), promptTokens: n(all?.prompt_tokens), completionTokens: n(all?.completion_tokens) },
      lapak: { budgetRp: n(lapak?.budget_rp), spentRp: n(lapak?.spent_rp), leftRp: Math.max(0, n(lapak?.budget_rp) - n(lapak?.spent_rp)) },
      byModel: byModel.map((r) => ({ model: r.model, requests: n(r.requests), promptTokens: n(r.prompt_tokens), completionTokens: n(r.completion_tokens), costRp: n(r.cost_rp), units: n(r.units) })),
      byTask: byTask.map((r) => ({ task: r.task, requests: n(r.requests), failed: n(r.failed), promptTokens: n(r.prompt_tokens), completionTokens: n(r.completion_tokens), costRp: n(r.cost_rp) })),
      daily: daily.map((r) => ({ day: r.day, requests: n(r.requests), tokens: n(r.tokens), costRp: n(r.cost_rp) })),
      creators: creators.map((r) => ({ name: r.name, requests: n(r.requests), tokens: n(r.tokens), costRp: n(r.cost_rp), leftRp: Math.max(0, n(r.budget_rp) - n(r.spent_rp)) })),
      recent: recent.map((r) => ({ at: r.created_at, name: r.name, task: r.task, model: r.model, ok: r.ok, promptTokens: r.prompt_tokens == null ? null : n(r.prompt_tokens), completionTokens: r.completion_tokens == null ? null : n(r.completion_tokens), costRp: n(r.cost_rp), units: r.units == null ? null : n(r.units) })),
    });
  } catch (error) {
    errorResponse(res, "Gagal memuat pemakaian AI", 500, error);
  }
};
