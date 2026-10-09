/** HIMMIH BUY in Business — the shapes the business_market_* functions return (20261008120000_himmih_business_market.sql). */
import type { MarketCondition, MarketDeliveryMethod, MarketListingStatus, MarketOrderStatus } from '../../market/vocabulary';

export interface ListingOrganization {
  id: string;
  name: string;
  org_type: string;
  country_code: string;
  verified: boolean;
}

export interface Listing {
  id: string;
  name: string;
  price: number;
  currency: string;
  category: string;
  subcategory: string;
  image: string | null;
  rating: number | null;
  sales_count: number;
  is_digital: boolean;
  status: MarketListingStatus;
  condition: MarketCondition;
  brand: string | null;
  is_imported: boolean;
  imported_from: string | null;
  location_country: string | null;
  location_city: string | null;
  pickup_available: boolean;
  local_contact: boolean;
  shipping_options: unknown;
  /** null = not counted (digital, or made to order). */
  stock: number | null;
  created_at: string;
  published_at: string | null;
  updated_at: string;
  organization: ListingOrganization | null;
  /** Only when one product is read (get / save). */
  description?: string;
  /** Only in the shop's list. */
  open_orders?: number;
  /** Only when one product is read. */
  orders?: Partial<Record<MarketOrderStatus, number>>;
  recent_orders?: Order[];
}

export interface OrderBuyer {
  id: string;
  name: string | null;
  username: string | null;
  avatar_url: string | null;
}

export interface Order {
  id: string;
  item_id: string | null;
  item_name: string;
  quantity: number;
  unit_price: number;
  price_paid: number;
  is_digital: boolean;
  status: MarketOrderStatus;
  delivery_method: MarketDeliveryMethod | null;
  delivery_country: string | null;
  tracking_code: string | null;
  created_at: string;
  status_changed_at: string;
  organization_id: string | null;
  image: string | null;
  buyer: OrderBuyer | null;
  /** Only for roles that ship (market.manage). */
  shipping_address?: string | null;
  contact_phone?: string | null;
  cancel_reason?: string | null;
}

export interface OrderEvent {
  id: number;
  kind: 'paid' | 'status_changed' | 'note' | 'cancelled';
  from_status: string | null;
  to_status: string | null;
  note: string | null;
  actor_kind: 'member' | 'buyer' | 'system';
  actor_name: string | null;
  created_at: string;
}

export interface OrderDetail extends Order {
  listing: { id: string; name: string; image: string | null; status: MarketListingStatus; stock: number | null } | null;
  events: OrderEvent[];
}

export interface MarketSummary {
  verified: boolean;
  listings: Partial<Record<MarketListingStatus, number>>;
  orders: Partial<Record<MarketOrderStatus, number>>;
  revenue: { total: number; last_30_days: number; orders_30_days: number; units_30_days: number };
  to_fulfil: number;
  low_stock: Array<{ id: string; name: string; stock: number }>;
  top_products: Array<{ id: string; name: string; sales_count: number; image: string | null }>;
}
