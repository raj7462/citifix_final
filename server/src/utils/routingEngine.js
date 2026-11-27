import { env } from '../config/env.js';

const CATEGORY_ROUTING_MAP = {
  'Damaged roads and potholes': {
    department: 'Public Works Department (PWD)',
    slaHours: 72,
    shortTag: 'PWD',
    higherAuthorityName: 'Chief Engineer & Vigilance Officer — Public Works Department (PWD)',
  },
  'Garbage dumping and poor sanitation': {
    department: 'Municipal Corporation of Delhi (MCD)',
    slaHours: 24,
    shortTag: 'MCD',
    higherAuthorityName: 'Municipal Commissioner — Public Health & Sanitation Wing (MCD)',
  },
  'Waterlogging and drainage problems': {
    department: 'Delhi Jal Board',
    slaHours: 36,
    shortTag: 'Jal Board',
    higherAuthorityName: 'Member (Drainage & Sewerage) — Delhi Jal Board Headquarters',
  },
  'Overflowing sewers and blocked drains': {
    department: 'Delhi Jal Board',
    slaHours: 24,
    shortTag: 'Jal Board',
    higherAuthorityName: 'Member (Drainage & Sewerage) — Delhi Jal Board Headquarters',
  },
  'Broken or uncovered manholes': {
    department: 'New Delhi Municipal Council (NDMC)',
    slaHours: 12,
    shortTag: 'NDMC',
    higherAuthorityName: 'Secretary & Chief Vigilance Officer — NDMC Civic Safety Cell',
  },
  'Illegal construction and encroachment': {
    department: 'Delhi Development Authority (DDA)',
    slaHours: 96,
    shortTag: 'DDA',
    higherAuthorityName: 'Principal Commissioner (Land & Enforcement) — DDA',
  },
};

export const routeComplaint = (category, tags = []) => {
  const normalizedTags = tags.map((t) => t.toLowerCase());
  if (normalizedTags.some((t) => t.includes('traffic') || t.includes('signal'))) {
    return {
      department: 'Delhi Traffic Police',
      slaHours: 24,
      shortTag: 'Traffic Police',
      higherAuthorityName: 'Joint Commissioner of Police (Traffic Headquarters)',
    };
  }
  if (normalizedTags.some((t) => t.includes('electric') || t.includes('wire') || t.includes('streetlight'))) {
    return {
      department: 'Electricity distribution company',
      slaHours: 36,
      shortTag: 'DISCOM',
      higherAuthorityName: 'Director (Operations & Public Grievance) — Power DISCOM',
    };
  }

  return (
    CATEGORY_ROUTING_MAP[category] || {
      department: 'Municipal Corporation of Delhi (MCD)',
      slaHours: 48,
      shortTag: 'MCD',
      higherAuthorityName: 'Municipal Commissioner — Central Grievance Cell',
    }
  );
};

/**
 * Recipient addresses come only from configuration, so complaint and citizen details
 * are never mailed to a guessed address.
 */
export const resolveHigherAuthorityTarget = (complaint) => {
  const routed = routeComplaint(complaint.category, complaint.tags || []);
  const department = complaint.routedDepartment || routed.department;
  const perDepartment = String(env.higherAuthorityEmails[department] || '').trim();
  const overrideEmail = (process.env.HIGHER_AUTHORITY_EMAIL || '').trim();
  const overrideName = (process.env.HIGHER_AUTHORITY_NAME || '').trim();

  return {
    name: overrideName || routed.higherAuthorityName,
    email: perDepartment || overrideEmail,
    department,
  };
};

export const getRoutingTable = () => CATEGORY_ROUTING_MAP;
