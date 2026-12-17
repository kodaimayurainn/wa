import fs from 'node:fs';
import path from 'node:path';

export const LEAD_STAGES = [
  'New Enquiry',
  'Checking Rates/Availability',
  'Contacted',
  'Confirmed',
  'Closed',
];

export class CrmStore {
  constructor({ persistPath = null } = {}) {
    this.persistPath = persistPath;
    this.leads = new Map();
    if (this.persistPath) {
      this.load();
    }
  }

  load() {
    try {
      if (fs.existsSync(this.persistPath)) {
        const raw = fs.readFileSync(this.persistPath, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item?.number) {
              this.leads.set(item.number, item);
            }
          }
        }
      }
    } catch {
      // Start fresh if file is unreadable
    }
  }

  save() {
    if (!this.persistPath) return;
    try {
      fs.mkdirSync(path.dirname(this.persistPath), { recursive: true });
      fs.writeFileSync(this.persistPath, JSON.stringify(this.listLeads(), null, 2), 'utf8');
    } catch {
      // Ignore write errors in restricted environments
    }
  }

  upsertLead({ number, name, stage, lastMessage, inquiryDetails, chatSummary }) {
    if (!number) return null;
    const now = new Date().toISOString();
    const existing = this.leads.get(number);

    const updated = {
      number,
      name: name || existing?.name || 'Guest',
      stage: stage || existing?.stage || 'New Enquiry',
      lastMessage: lastMessage ?? existing?.lastMessage ?? '',
      inquiryDetails: inquiryDetails ?? existing?.inquiryDetails ?? '',
      chatSummary: chatSummary ?? existing?.chatSummary ?? [],
      notes: existing?.notes || '',
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    this.leads.set(number, updated);
    this.save();
    return updated;
  }

  updateLead(number, { stage, notes, name }) {
    const existing = this.leads.get(number);
    if (!existing) return null;

    if (stage && LEAD_STAGES.includes(stage)) {
      existing.stage = stage;
    }
    if (typeof notes === 'string') {
      existing.notes = notes;
    }
    if (typeof name === 'string' && name.trim()) {
      existing.name = name.trim();
    }
    existing.updatedAt = new Date().toISOString();
    this.leads.set(number, existing);
    this.save();
    return existing;
  }

  listLeads() {
    return Array.from(this.leads.values()).sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  }

  getStats() {
    const leads = this.listLeads();
    return {
      totalLeads: leads.length,
      newEnquiries: leads.filter((l) => l.stage === 'New Enquiry').length,
      checkingRates: leads.filter((l) => l.stage === 'Checking Rates/Availability').length,
      contacted: leads.filter((l) => l.stage === 'Contacted').length,
      confirmed: leads.filter((l) => l.stage === 'Confirmed').length,
      closed: leads.filter((l) => l.stage === 'Closed').length,
    };
  }
}
