import type React from 'react';
import {
  LayoutDashboard, Users, Calendar, CalendarClock, Package, MessageSquare, Image as ImageIcon,
  Wallet, BarChart2, Building2, Sparkles,
} from 'lucide-react';
import type { HubSection } from '../../lib/professionalHub';

/** Each Hub section's icon and name: the panel's tool list and the section's own bar read them. */
export const HUB_SECTION_META: Record<HubSection, {
  icon: React.ComponentType<{ size?: number; className?: string; 'aria-hidden'?: boolean }>;
  labelKey: string;
  fallback: string;
}> = {
  overview: { icon: LayoutDashboard, labelKey: 'hubPanelTitle', fallback: 'O teu painel' },
  clients: { icon: Users, labelKey: 'hubNavClients', fallback: 'Clientes' },
  schedule: { icon: Calendar, labelKey: 'hubNavSchedule', fallback: 'Agenda' },
  availability: { icon: CalendarClock, labelKey: 'hubNavAvailability', fallback: 'Horário' },
  services: { icon: Package, labelKey: 'hubNavServices', fallback: 'Serviços' },
  panfilo: { icon: Sparkles, labelKey: 'hubNavPanfilo', fallback: 'Panfilo.ai' },
  messages: { icon: MessageSquare, labelKey: 'hubNavMessages', fallback: 'Mensagens' },
  content: { icon: ImageIcon, labelKey: 'hubNavContent', fallback: 'Conteúdo' },
  finance: { icon: Wallet, labelKey: 'hubNavFinance', fallback: 'Finanças' },
  analytics: { icon: BarChart2, labelKey: 'hubNavAnalytics', fallback: 'Análises' },
  mypage: { icon: Building2, labelKey: 'hubNavMyPage', fallback: 'A minha página' },
};
