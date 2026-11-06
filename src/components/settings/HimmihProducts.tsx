import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight, BadgeCheck, BarChart3, Briefcase, Building2, FileText, FolderOpen, KeyRound, Link2, Lock, Megaphone, MessageSquare,
  Mic, ShieldCheck, Sparkles, Target, UserRound, Users,
} from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { UiCard } from '../ui/Surface';
import './settings.css';

/**
 * Settings › Também da HIMMIH: each of the platform's other products explained on a page of its own
 * before the member leaves for it (the owner, 2026-11-06: "uma página que explica cada um de forma
 * profissional e real … e ao lado um link para continuar"). Every line says what the product really
 * does today; nothing here sells — the native app never points at a purchase.
 */

export type HimmihProductId = 'business' | 'ads' | 'talent' | 'panfilo';
type Icon = React.ComponentType<{ size?: number; className?: string; 'aria-hidden'?: boolean }>;

interface Product {
  icon: Icon;
  name: string;
  /** Dictionary key prefix: <prefix>Lead, <prefix>Cta and <prefix>F<n>Title / Body. */
  prefix: string;
  features: Icon[];
  /** Where Continue goes: the product itself, exactly where the Settings row used to go. */
  to: string;
}

export const HIMMIH_PRODUCTS: Readonly<Record<HimmihProductId, Product>> = {
  business: { icon: Building2, name: 'HIMMIH Business', prefix: 'productBusiness', features: [BadgeCheck, Users, Link2, Briefcase, KeyRound], to: '/business-sso' },
  ads: { icon: Megaphone, name: 'HIMMIH Ads', prefix: 'productAds', features: [Target, ShieldCheck, Lock, BarChart3], to: '/ads-sso' },
  talent: { icon: Briefcase, name: 'HIMMIH Talent', prefix: 'productTalent', features: [Building2, UserRound, FileText, Lock], to: '/jobs' },
  panfilo: { icon: Sparkles, name: 'Panfilo.ai', prefix: 'productPanfilo', features: [MessageSquare, FolderOpen, Mic, BadgeCheck], to: '/my-journey' },
};

export function HimmihProduct({ id }: { id: HimmihProductId }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const product = HIMMIH_PRODUCTS[id];
  const ProductIcon = product.icon;
  return (
    <>
      <div className="settings-hero">
        <span className="settings-hero-mark" aria-hidden="true"><ProductIcon size={40} /></span>
        <h2 className="settings-hero-title">{product.name}</h2>
        <p className="settings-hero-lead">{t(`${product.prefix}Lead`)}</p>
        <button type="button" className="ui-pill ui-pill--primary ui-pill--keep-label product-continue" onClick={() => navigate(product.to)}>
          {t(`${product.prefix}Cta`)}
          <ArrowRight size={16} aria-hidden />
        </button>
      </div>
      <UiCard>
        {product.features.map((FeatureIcon, index) => (
          <div key={index} className="ui-list-row">
            <FeatureIcon className="ui-list-icon" aria-hidden />
            <span className="ui-list-main">
              <span className="ui-list-title">{t(`${product.prefix}F${index + 1}Title`)}</span>
              <span className="ui-list-desc">{t(`${product.prefix}F${index + 1}Body`)}</span>
            </span>
          </div>
        ))}
      </UiCard>
    </>
  );
}
