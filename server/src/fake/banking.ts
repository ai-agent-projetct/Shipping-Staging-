/**
 * Demo banking for the fake dataset: bank journals shaped like the source's (invented bank names), opening
 * balances, and bank statements whose lines are still to be reconciled (dashboard "Reconcile N Items").
 * Idempotent: journals are matched by code, statements are only added to journals that have none.
 */
import { tx, one, all, type Db } from '../db.ts';
import { write, hooks, type Ctx } from '../orm.ts';
import { ensureAccountingParity } from '../logic/accounting.ts';

// [code, name, colour, in-hand journal, opening balance]
const BANKS: [string, string, number, boolean, number][] = [
  ['CBD', 'Crescent Bank Detention - 18822', 3, false, 4_385_000], ['HBC', 'Harbor Bank Current AC # 50219', 6, false, 27_640_500],
  ['HBS', 'Harbor Bank Saving A/C # 4410', 7, false, 19_870_250], ['SDIH', 'Security Deposit (In Hand)', 8, true, 1_668_000],
  ['UCB', 'Union Capital Bank - 402118', 9, false, 9_215_400],
];

export async function demoBanking(ctx: Ctx) {
  await tx(async (c: Db) => {
    await ensureAccountingParity(c);
    const misc = (await one(c, `select id from account_journal where code = 'MISC'`))!.id;
    const main = (await one(c, `select default_account_id a from account_journal where code = 'BNK1'`))!.a;
    const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv'); };
    for (const [i, [code, name, color, inHand, opening]] of BANKS.entries()) {
      if (await one(c, `select 1 from account_journal where code = $1`, [code])) continue;
      const acc = await write(c, 'account.account', null, { code: String(1011 + i), name, account_type: 'asset_cash' }, ctx);
      await write(c, 'account.journal', null, { name, code, type: 'bank', default_account_id: acc, color, is_in_hand_journal: inHand, sequence: 10 }, ctx);
      const mv = await write(c, 'account.move', null, { move_type: 'entry', journal_id: misc, date: day(-45), ref: `Opening balance ${name}`,
        line_ids: [{ account_id: acc, debit: opening, credit: 0, name: 'Opening balance' }, { account_id: main, debit: 0, credit: opening, name: `Transfer to ${name}` }] }, ctx);
      await hooks['account.move'].actions!.action_post(c, mv, ctx);
    }
    // statements: open customer invoices paid into the bank, not matched yet (1 line on HBS, 2 on UCB); a closed one on the others
    const open = await all(c, `select m.name, m.partner_id, m.amount_residual::float r from account_move m where m.state = 'posted' and m.move_type = 'out_invoice'
      and m.payment_state in ('not_paid', 'partial') and m.amount_residual > 1000 order by m.invoice_date desc limit 3`);
    for (const [code, n] of [['HBS', 1], ['UCB', 2], ['CBD', 0], ['HBC', 0]] as const) {
      const j = await one(c, `select id, name from account_journal where code = $1`, [code]);
      if (!j || (await one(c, `select 1 from account_bank_statement where journal_id = $1`, [j.id]))) continue;
      const lines = open.splice(0, n).map((inv) => ({ date: day(-3), payment_ref: `${inv.name} (receipt)`, partner_id: inv.partner_id, amount: Math.round(inv.r) }));
      const total = lines.reduce((s, l) => s + l.amount, 0);
      await write(c, 'account.bank.statement', null, { name: `${code}/${day(0).slice(0, 7)}/0001`, journal_id: j.id, date: day(-3), balance_start: 0, balance_end_real: total || 1_250_000, line_ids: lines }, ctx);
    }
  });
}
