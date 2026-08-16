import type { ResumeData } from '../../types.js';
import { getSupabaseServerClient, hasSupabaseServerConfig } from './serverClient.js';

function today() {
  return new Date().toISOString().slice(0, 10);
}

export async function trackSaleStats(amount: number) {
  if (!hasSupabaseServerConfig()) return;
  const supabase = getSupabaseServerClient();
  const date = today();

  await supabase.rpc('increment_daily_stat', { stat_date: date, stat_name: 'sales_count', amount: 1 }).throwOnError();
  await supabase.rpc('increment_daily_stat', { stat_date: date, stat_name: 'revenue', amount: amount || 0 }).throwOnError();
  await supabase.from('analytics_events').insert({
    event_name: 'payment_approved',
    entity: 'transactions',
    amount: amount || 0
  });
}

export async function trackAnalyticsEvent(event: string, resume?: ResumeData, amount?: number, paymentId?: string) {
  if (!hasSupabaseServerConfig()) return;
  const supabase = getSupabaseServerClient();
  const date = today();

  if (event === 'visitor') {
    await supabase.rpc('increment_daily_stat', { stat_date: date, stat_name: 'visitors', amount: 1 }).throwOnError();
    await supabase.from('analytics_events').insert({ event_name: 'visitor', entity: 'stats_daily' });
    return;
  }

  if (event === 'resume_generated' && resume) {
    const city = resume.personalInfo.address?.split(',')[0]?.split('-')[0]?.trim() || 'Nao informada';
    const lead = {
      name: resume.personalInfo.name,
      email: resume.personalInfo.email,
      phone: resume.personalInfo.phone,
      age: resume.personalInfo.age,
      city,
      job_title: resume.personalInfo.jobTitle,
      template: resume.style?.template
    };

    const { data: lightLead, error: lightError } = await supabase
      .from('leads_light')
      .insert(lead)
      .select('id')
      .single();
    if (lightError) throw lightError;

    await supabase.from('lead_snapshots').insert({
      lead_id: lightLead.id,
      resume_snapshot: resume
    }).throwOnError();

    await supabase.from('leads').insert({
      ...lead,
      full_data_backup: resume
    });

    await supabase.from('analytics_events').insert({
      event_name: 'lead_created',
      entity: 'leads_light',
      entity_id: lightLead.id,
      metadata: {
        template: resume.style?.template || null,
        city,
        jobTitle: resume.personalInfo.jobTitle || null
      }
    });

    await supabase.rpc('increment_daily_stat', { stat_date: date, stat_name: 'leads', amount: 1 }).throwOnError();
    await supabase.rpc('increment_daily_stat', { stat_date: date, stat_name: 'resumes', amount: 1 }).throwOnError();
    return;
  }

  if (event === 'sale') {
    console.warn('[analytics] Ignoring client-side sale event. Sales are recorded by payment webhook.', paymentId, amount);
  }
}
