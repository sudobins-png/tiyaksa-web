import type { AssistantPreferences } from './types';

export function preferencesLine(p: AssistantPreferences): string {
  return [
    p.aptType,
    p.rooms,
    p.areaSqm && `${p.areaSqm} м²`,
    p.repairType && `ремонт: ${p.repairType.toLowerCase()}`,
    p.interiorStyle && `стиль: ${p.interiorStyle}`,
    p.colorTone && `тона: ${p.colorTone}`,
    p.hasDesign && `дизайн-проект: ${p.hasDesign}`,
    p.notes && `заметка: ${p.notes}`,
  ]
    .filter(Boolean)
    .join(' · ');
}
