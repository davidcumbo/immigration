import React, { useState, useEffect } from 'react';
import { ShoppingBag, Tag, Search, PlusCircle, CreditCard, ChevronRight, Store, Calendar, TrendingUp, DollarSign, Wallet, ArrowRight, Download, Package, Check, X, ShieldAlert, Award, FileText, Sparkles, Plus, Trash2, Upload, Filter } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { supabase } from '../lib/supabase';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';
import { Avatar } from '../components/Avatar';

interface MarketItem {
  id: string;
  name: string;
  price: number;
  category: 'apparel' | 'guides' | 'services' | 'gastronomy' | 'art';
  displayCategory?: string;
  currency?: string;
  description: string;
  image: string;
  seller: {
    name: string;
    avatar?: string;
    isVerified: boolean;
    id: string;
  };
  rating: number;
  salesCount: number;
  isDigital: boolean;
}

const ECOMMERCE_CATEGORIES = [
  { id: 'tenis_sapatilhas', dbCategory: 'apparel' as const, label: '👟 Ténis & Sapatilhas' },
  { id: 'telemoveis_tecnologia', dbCategory: 'art' as const, label: '📱 Telemóveis & Tecnologia' },
  { id: 'moda_masculina', dbCategory: 'guides' as const, label: '👔 Moda Masculina' },
  { id: 'moda_feminina', dbCategory: 'services' as const, label: '👗 Moda Feminina' },
  { id: 'relogios_acessorios', dbCategory: 'gastronomy' as const, label: '⌚ Relógios & Smartwatches' },
  { id: 'computadores_tablets', dbCategory: 'art' as const, label: '💻 Computadores & Tablets' },
  { id: 'eletrodomesticos_cozinha', dbCategory: 'gastronomy' as const, label: '🍳 Eletrodomésticos & Cozinha' },
  { id: 'perfumes_cosmeticos', dbCategory: 'services' as const, label: '💄 Perfumes & Cosméticos' },
  { id: 'saude_suplementos', dbCategory: 'services' as const, label: '🏥 Saúde & Suplementos' },
  { id: 'desporto_fitness', dbCategory: 'apparel' as const, label: '⚽ Desporto & Fitness' },
  { id: 'consolas_jogos', dbCategory: 'art' as const, label: '🎮 Consolas & Jogos' },
  { id: 'joias_bijuteria', dbCategory: 'guides' as const, label: '💎 Joias & Bijuteria' },
  { id: 'livros_ebooks', dbCategory: 'guides' as const, label: '📚 Livros & E-books' },
  { id: 'casa_jardim_decoracao', dbCategory: 'gastronomy' as const, label: '🏠 Casa, Jardim & Decoração' },
  { id: 'malas_mochilas', dbCategory: 'apparel' as const, label: '🎒 Malas & Mochilas' },
  { id: 'calcado_feminino', dbCategory: 'apparel' as const, label: '🥿 Calçado Feminino' },
  { id: 'auscultadores_colunas', dbCategory: 'art' as const, label: '🎧 Auscultadores & Colunas' },
  { id: 'brinquedos_hobbies', dbCategory: 'art' as const, label: '🧸 Brinquedos & Hobbies' },
  { id: 'animais_estimacao', dbCategory: 'gastronomy' as const, label: '🐱 Animais de Estimação' },
  { id: 'ferramentas_bricolage', dbCategory: 'services' as const, label: '🛠️ Ferramentas & Bricolage' },
  { id: 'camaras_fotografia', dbCategory: 'art' as const, label: '📷 Câmaras & Fotografia' },
  { id: 'acessorios_carros', dbCategory: 'services' as const, label: '🚗 Acessórios para Carros' },
  { id: 'oculos_acessorios', dbCategory: 'apparel' as const, label: '🕶️ Óculos & Acessórios' },
  { id: 'bebes_criancas', dbCategory: 'guides' as const, label: '🍼 Bebés & Crianças' },
  { id: 'outros', dbCategory: 'apparel' as const, label: '📦 Outros Produtos' }
];

const ECOMMERCE_CURRENCIES = [
  { id: 'E', symbol: 'E', label: 'EmigrantCoins (E)', rate: 1.0 },
  { id: 'EUR', symbol: '€', label: 'Euro (€)', rate: 10.0 },
  { id: 'USD', symbol: '$', label: 'Dólar Americano ($)', rate: 9.5 },
  { id: 'GBP', symbol: '£', label: 'Libra Esterlina (£)', rate: 12.0 },
  { id: 'CHF', symbol: 'CHF', label: 'Franco Suíço (CHF)', rate: 10.5 },
  { id: 'BRL', symbol: 'R$', label: 'Real Brasileiro (R$)', rate: 1.6 },
  { id: 'AOA', symbol: 'Kz', label: 'Kwanza Angolano (Kz)', rate: 0.01 },
  { id: 'XOF', symbol: 'FCFA', label: 'Franco CFA (FCFA)', rate: 0.015 },
  { id: 'MZN', symbol: 'MT', label: 'Metical Moçambicano (MT)', rate: 0.14 },
  { id: 'CAD', symbol: 'C$', label: 'Dólar Canadiano (C$)', rate: 7.0 },
  { id: 'AUD', symbol: 'A$', label: 'Dólar Australiano (A$)', rate: 6.5 },
  { id: 'JPY', symbol: '¥', label: 'Iene Japonês (¥)', rate: 0.06 }
];

const getCurrencyObj = (curId: string | undefined) => {
  return ECOMMERCE_CURRENCIES.find(c => c.id === curId) || ECOMMERCE_CURRENCIES[0];
};

const formatPriceInCurrency = (priceInCoins: number, curId: string | undefined) => {
  const cur = getCurrencyObj(curId);
  const displayVal = priceInCoins / cur.rate;
  return `${cur.symbol} ${displayVal.toFixed(cur.id === 'E' ? 1 : 2)}`;
};

const mapDbCategoryToSubcategory = (dbCat: string): string => {
  if (dbCat === 'apparel') return 'tenis_sapatilhas';
  if (dbCat === 'art') return 'telemoveis_tecnologia';
  if (dbCat === 'guides') return 'moda_masculina';
  if (dbCat === 'services') return 'moda_feminina';
  if (dbCat === 'gastronomy') return 'relogios_acessorios';
  return dbCat;
};

const getCategoryLabel = (displayCategory: string | undefined, dbCategory: string) => {
  const catId = displayCategory || mapDbCategoryToSubcategory(dbCategory);
  const catObj = ECOMMERCE_CATEGORIES.find(c => c.id === catId);
  return catObj ? catObj.label : 'Outros Produtos';
};

interface PurchaseRecord {
  id: string;
  itemId: string;
  itemName: string;
  price: number;
  date: string;
  sellerName: string;
  image: string;
  isDigital: boolean;
}

interface SaleRecord {
  id: string;
  itemName: string;
  price: number;
  date: string;
  buyerName: string;
}

const PRESET_IMAGES = [
  { url: 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?q=80&w=600', name: 'Ténis & Sapatilhas' },
  { url: 'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?q=80&w=600', name: 'Telemóveis & Tecnologia' },
  { url: 'https://images.unsplash.com/photo-1507679799987-c73779587ccf?q=80&w=600', name: 'Moda Masculina' },
  { url: 'https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?q=80&w=600', name: 'Moda Feminina' },
  { url: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?q=80&w=600', name: 'Relógios & Acessórios' },
  { url: 'https://images.unsplash.com/photo-1549298916-b41d501d3772?q=80&w=600', name: 'Outros Produtos' },
];

const INITIAL_ITEMS: MarketItem[] = [
  {
    id: 'm1',
    name: 'Sapatilhas Nike Air Max Aura Premium',
    price: 120.0,
    category: 'apparel',
    description: 'Sapatilhas de corrida premium com amortecimento de ar, ideais para o dia a dia ou prática desportiva. Conforto extraordinário e durabilidade.',
    image: 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?q=80&w=600',
    seller: {
      name: 'SportZone Premium',
      isVerified: true,
      id: 'edx_consulting',
    },
    rating: 5.0,
    salesCount: 142,
    isDigital: false,
  },
  {
    id: 'm2',
    name: 'Smartphone Pro Max 256GB Desbloqueado',
    price: 1199.0,
    category: 'art',
    description: 'Último modelo com ecrã Super Retina XDR, câmara profissional de 48MP e bateria de longa duração. Totalmente desbloqueado para qualquer operadora.',
    image: 'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?q=80&w=600',
    seller: {
      name: 'TechStore PT',
      isVerified: true,
      id: 'maria_castro',
    },
    rating: 4.9,
    salesCount: 68,
    isDigital: false,
  },
  {
    id: 'm3',
    name: 'Blazer Masculino Slim Fit Premium',
    price: 85.0,
    category: 'guides',
    description: 'Blazer clássico com corte moderno ajustado. Perfeito para eventos formais, reuniões ou looks casuais sofisticados.',
    image: 'https://images.unsplash.com/photo-1507679799987-c73779587ccf?q=80&w=600',
    seller: {
      name: 'ModaHomem Oficial',
      isVerified: true,
      id: 'seller_translate',
    },
    rating: 4.8,
    salesCount: 35,
    isDigital: false,
  },
  {
    id: 'm4',
    name: 'Vestido Floral de Verão Fluído',
    price: 39.90,
    category: 'services',
    description: 'Vestido leve e fresco com padrão floral elegante, perfeito para dias ensolarados, passeios ou saídas à noite.',
    image: 'https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?q=80&w=600',
    seller: {
      name: 'Chic Boutique',
      isVerified: false,
      id: 'seller_dsh',
    },
    rating: 4.7,
    salesCount: 19,
    isDigital: false,
  },
  {
    id: 'm5',
    name: 'Smartwatch Sport Inteligente GPS',
    price: 59.0,
    category: 'gastronomy',
    description: 'Mede o ritmo cardíaco, passos, calorias, qualidade do sono e tem GPS integrado. Compatível com Android e iOS.',
    image: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?q=80&w=600',
    seller: {
      name: 'SmartGadgets',
      isVerified: true,
      id: 'seller_transexpress',
    },
    rating: 4.9,
    salesCount: 27,
    isDigital: false,
  },
  {
    id: 'm6',
    name: 'Ténis Casual Streetwear Branco Unissexo',
    price: 49.90,
    category: 'apparel',
    description: 'Ténis minimalistas brancos, fáceis de combinar com qualquer estilo de roupa. Fabricados em pele sintética de alta qualidade.',
    image: 'https://images.unsplash.com/photo-1549298916-b41d501d3772?q=80&w=600',
    seller: {
      name: 'CalçadoModerno',
      isVerified: true,
      id: 'zuri_lang',
    },
    rating: 4.9,
    salesCount: 52,
    isDigital: false,
  }
];

export function MarketPage() {
  const { t, language } = useLanguage();
  const { session, profile: userProfile } = useAuth();
  const { addToast } = useToast();

  const [activeTab, setActiveTab] = useState<'browse' | 'sell' | 'my-shop' | 'purchases'>('browse');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  
  // Real Database Wallet Balance & Stats
  const [walletBalance, setWalletBalance] = useState<number>(0);
  const [walletStats, setWalletStats] = useState({ total_spent: 0, total_earned: 0 });

  // Real Database Market Items List
  const [marketItems, setMarketItems] = useState<MarketItem[]>([]);
  const [isLoadingItems, setIsLoadingItems] = useState(true);

  // Real Database Purchase Records
  const [purchasedItems, setPurchasedItems] = useState<PurchaseRecord[]>([]);
  const [isLoadingPurchases, setIsLoadingPurchases] = useState(false);

  // Real Database Sales Records (for "My Shop" stats)
  const [salesRecords, setSalesRecords] = useState<SaleRecord[]>([]);

  // New Item Listing Form State
  const [newItemName, setNewItemName] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('');
  const [newItemCategory, setNewItemCategory] = useState<string>('tenis_sapatilhas');
  const [newItemCurrency, setNewItemCurrency] = useState<string>('E');
  const [newItemDesc, setNewItemDesc] = useState('');
  const [newItemImage, setNewItemImage] = useState(PRESET_IMAGES[0].url);
  const [isDigital, setIsDigital] = useState(false);
  const [customImageActive, setCustomImageActive] = useState(true); // Default to custom upload
  const [customImageUrl, setCustomImageUrl] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const handleFileUpload = async (file: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      addToast('Por favor, selecione apenas arquivos de imagem.', 'error');
      return;
    }
    
    setIsUploading(true);
    try {
      const fileExt = file.name.split('.').pop();
      const uniqueId = Math.random().toString(36).substring(2, 15);
      const fileName = `${session?.user?.id || 'anonymous'}-${uniqueId}.${fileExt}`;
      const filePath = `${fileName}`;

      const { data, error } = await supabase.storage
        .from('market')
        .upload(filePath, file, {
          cacheControl: '3600',
          upsert: false
        });

      if (error) {
        console.error('Erro no upload da imagem:', error);
        addToast('Erro ao fazer upload da imagem: ' + error.message, 'error');
      } else {
        const { data: { publicUrl } } = supabase.storage
          .from('market')
          .getPublicUrl(filePath);

        setCustomImageUrl(publicUrl);
        setCustomImageActive(true);
        addToast('Imagem de capa carregada com sucesso!', 'success');
      }
    } catch (err: any) {
      console.error('Exceção no upload:', err);
      addToast('Erro inesperado no upload.', 'error');
    } finally {
      setIsUploading(false);
    }
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileUpload(e.dataTransfer.files[0]);
    }
  };

  // Selected item for Checkout modal
  const [selectedItemForCheckout, setSelectedItemForCheckout] = useState<MarketItem | null>(null);
  const [selectedItemDetail, setSelectedItemDetail] = useState<MarketItem | null>(null);
  const [checkoutShippingAddress, setCheckoutShippingAddress] = useState('');
  const [checkoutContactPhone, setCheckoutContactPhone] = useState('');
  const [isProcessingCheckout, setIsProcessingCheckout] = useState(false);

  // --- DATABASE DATA FETCHING FUNCTIONS ---
  
  const fetchWallet = async () => {
    if (!session?.user?.id) return;
    try {
      const { data, error } = await supabase
        .from('market_wallets')
        .select('balance, total_spent, total_earned')
        .eq('id', session.user.id)
        .maybeSingle();

      if (error) {
        console.error('Erro ao buscar carteira:', error);
      } else if (data) {
        setWalletBalance(Number(data.balance));
        setWalletStats({
          total_spent: Number(data.total_spent || 0),
          total_earned: Number(data.total_earned || 0)
        });
      } else {
        // Fallback wallet creation if profile trigger didn't fire for any reason
        const { error: insertError } = await supabase
          .from('market_wallets')
          .insert({ id: session.user.id, balance: 750.00 });
        
        if (!insertError) {
          setWalletBalance(750.00);
          setWalletStats({ total_spent: 0, total_earned: 0 });
        }
      }
    } catch (err) {
      console.error('Exceção ao buscar carteira:', err);
    }
  };

  const fetchMarketItems = async () => {
    setIsLoadingItems(true);
    try {
      const { data, error } = await supabase
        .from('market_items')
        .select(`
          id,
          name,
          price,
          category,
          description,
          image,
          seller_id,
          rating,
          sales_count,
          is_digital,
          status,
          seller:profiles(id, full_name, username, avatar_url)
        `)
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Erro ao buscar produtos:', error);
        addToast('Erro ao carregar anúncios do mercado.', 'error');
      } else if (data) {
        const items: MarketItem[] = data.map((d: any) => {
          let desc = d.description || '';
          let displayCategory = mapDbCategoryToSubcategory(d.category);
          let currency = 'E';
          
          const metaMatch = desc.match(/\[cat:([a-z_]+)\]\[cur:([A-Z]+)\]$/);
          if (metaMatch) {
            displayCategory = metaMatch[1];
            currency = metaMatch[2];
            desc = desc.replace(/\n\n\[cat:[a-z_]+\]\[cur:[A-Z]+\]$/, '');
          } else {
            const catMatch = desc.match(/\[cat:([a-z_]+)\]$/);
            if (catMatch) {
              displayCategory = catMatch[1];
              desc = desc.replace(/\n\n\[cat:[a-z_]+\]$/, '');
            }
            const curMatch = desc.match(/\[cur:([A-Z]+)\]$/);
            if (curMatch) {
              currency = curMatch[2];
              desc = desc.replace(/\n\n\[cur:[A-Z]+\]$/, '');
            }
          }
          
          return {
            id: d.id,
            name: d.name,
            price: Number(d.price),
            category: d.category,
            displayCategory,
            currency,
            description: desc,
            image: d.image || PRESET_IMAGES[0].url,
            seller: {
              id: d.seller_id,
              name: d.seller?.full_name || d.seller?.username || 'Emigrante',
              avatar: d.seller?.avatar_url,
              isVerified: d.seller_id === 'edx_consulting' || d.seller_id === 'maria_castro' || (d.seller?.username && d.seller.username.toLowerCase().includes('admin')),
            },
            rating: Number(d.rating || 5.0),
            salesCount: d.sales_count || 0,
            isDigital: d.is_digital,
          };
        });
        setMarketItems(items);
      }
    } catch (err) {
      console.error('Exceção ao buscar produtos:', err);
    } finally {
      setIsLoadingItems(false);
    }
  };

  const fetchPurchases = async () => {
    if (!session?.user?.id) return;
    setIsLoadingPurchases(true);
    try {
      const { data, error } = await supabase
        .from('market_purchases')
        .select(`
          id,
          item_id,
          item_name,
          price_paid,
          is_digital,
          created_at,
          seller:profiles!seller_id(full_name, username),
          item:market_items(image)
        `)
        .eq('buyer_id', session.user.id)
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Erro ao carregar compras:', error);
      } else if (data) {
        const records: PurchaseRecord[] = data.map((d: any) => ({
          id: d.id,
          itemId: d.item_id,
          itemName: d.item_name,
          price: Number(d.price_paid),
          date: new Date(d.created_at).toLocaleDateString('pt-PT'),
          sellerName: d.seller?.full_name || d.seller?.username || 'Vendedor',
          image: d.item?.image || PRESET_IMAGES[0].url,
          isDigital: d.is_digital,
        }));
        setPurchasedItems(records);
      }
    } catch (err) {
      console.error('Exceção ao carregar compras:', err);
    } finally {
      setIsLoadingPurchases(false);
    }
  };

  const fetchSales = async () => {
    if (!session?.user?.id) return;
    try {
      const { data, error } = await supabase
        .from('market_purchases')
        .select(`
          id,
          item_name,
          price_paid,
          created_at,
          buyer:profiles!buyer_id(full_name, username)
        `)
        .eq('seller_id', session.user.id)
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Erro ao carregar histórico de vendas:', error);
      } else if (data) {
        const records: SaleRecord[] = data.map((d: any) => ({
          id: d.id,
          itemName: d.item_name,
          price: Number(d.price_paid),
          date: new Date(d.created_at).toLocaleDateString('pt-PT'),
          buyerName: d.buyer?.full_name || d.buyer?.username || 'Comprador'
        }));
        setSalesRecords(records);
      }
    } catch (err) {
      console.error('Exceção ao carregar histórico de vendas:', err);
    }
  };

  // Sync data with Supabase on component mount & user auth state change
  useEffect(() => {
    if (session?.user?.id) {
      fetchWallet();
      fetchMarketItems();
      fetchPurchases();
      fetchSales();
    } else {
      // Fetch public items even if logged out
      fetchMarketItems();
    }
  }, [session?.user?.id]);

  // Handle Free EmigrantCoins Drop using security definer RPC
  const handleClaimFreeCoins = async () => {
    if (!session) {
      addToast('Por favor, faça login para resgatar moedas.', 'error');
      return;
    }
    try {
      const { error } = await supabase.rpc('claim_free_coins');
      if (error) {
        console.error('Erro no RPC claim_free_coins:', error);
        addToast('Não foi possível resgatar: ' + error.message, 'error');
      } else {
        addToast('🎉 Você recebeu uma remessa de Apoio de E 250.00 EmigrantCoins!', 'success');
        fetchWallet();
      }
    } catch (err: any) {
      console.error('Exceção ao reivindicar moedas:', err);
      addToast('Erro ao processar resgate de moedas.', 'error');
    }
  };

  // Create Listing directly in market_items table
  const handleCreateListing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) {
      addToast('Por favor, faça login para criar anúncios.', 'error');
      return;
    }
    if (!newItemName || !newItemPrice || !newItemDesc) {
      addToast('Por favor, preencha todos os campos obrigatórios.', 'error');
      return;
    }

    if (customImageActive && !customImageUrl) {
      addToast('Por favor, faça o upload de uma imagem de capa ou use um preset.', 'error');
      return;
    }

    const priceNum = parseFloat(newItemPrice);
    if (isNaN(priceNum) || priceNum <= 0) {
      addToast('Por favor, insira um preço válido maior que zero.', 'error');
      return;
    }

    const imageUrl = customImageActive ? customImageUrl : newItemImage;

    const catObj = ECOMMERCE_CATEGORIES.find(c => c.id === newItemCategory);
    const dbCategory = catObj ? catObj.dbCategory : 'apparel';
    const curObj = getCurrencyObj(newItemCurrency);
    const priceInCoins = priceNum * curObj.rate;
    const descriptionWithMeta = `${newItemDesc}\n\n[cat:${newItemCategory}][cur:${newItemCurrency}]`;

    try {
      const { error } = await supabase
        .from('market_items')
        .insert({
          name: newItemName,
          price: priceInCoins,
          category: dbCategory,
          description: descriptionWithMeta,
          image: imageUrl,
          seller_id: session.user.id,
          is_digital: isDigital,
          status: 'active'
        });

      if (error) {
        console.error('Erro ao inserir item:', error);
        addToast('Erro ao criar anúncio: ' + error.message, 'error');
      } else {
        addToast('🚀 Produto anunciado com sucesso no Mercado de Emigrantes!', 'success');
        
        // Reset form
        setNewItemName('');
        setNewItemPrice('');
        setNewItemCurrency('E');
        setNewItemDesc('');
        setIsDigital(false);
        setCustomImageActive(true);
        setCustomImageUrl('');
        
        // Refresh items & stats
        fetchMarketItems();
        
        // Redirect to Browse
        setActiveTab('browse');
      }
    } catch (err: any) {
      console.error('Exceção ao criar anúncio:', err);
      addToast('Erro inesperado ao anunciar produto.', 'error');
    }
  };

  // Remove own item directly in market_items table (governed by RLS)
  const handleRemoveItem = async (itemId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!session) return;
    if (!confirm('Deseja realmente remover esta listagem do Mercado?')) return;
    
    try {
      const { error } = await supabase
        .from('market_items')
        .delete()
        .eq('id', itemId)
        .eq('seller_id', session.user.id);

      if (error) {
        console.error('Erro ao excluir item:', error);
        addToast('Erro ao remover listagem: ' + error.message, 'error');
      } else {
        addToast('Listagem removida com sucesso.', 'success');
        fetchMarketItems();
      }
    } catch (err) {
      console.error('Exceção ao excluir item:', err);
      addToast('Erro inesperado ao remover item.', 'error');
    }
  };

  // Buy Item Action (opens checkout)
  const handleOpenCheckout = (item: MarketItem) => {
    if (!session) {
      addToast('Por favor, faça login para adquirir itens.', 'error');
      return;
    }
    if (item.seller.id === session.user.id) {
      addToast('Você não pode comprar o seu próprio produto.', 'error');
      return;
    }

    if (walletBalance < item.price) {
      addToast('Saldo insuficiente em EmigrantCoins. Resgate moedas grátis no painel!', 'error');
      return;
    }

    setSelectedItemForCheckout(item);
    setCheckoutShippingAddress('');
    setCheckoutContactPhone('');
  };

  // Process checkout transaction via the secure process_market_purchase RPC
  const handleProcessPurchase = async () => {
    if (!session) return;
    if (!selectedItemForCheckout) return;

    if (!selectedItemForCheckout.isDigital && !checkoutShippingAddress) {
      addToast('Por favor, preencha o endereço de envio para produtos físicos.', 'error');
      return;
    }

    setIsProcessingCheckout(true);

    try {
      const { data, error } = await supabase.rpc('process_market_purchase', {
        item_id_param: selectedItemForCheckout.id,
        shipping_address_param: selectedItemForCheckout.isDigital ? null : checkoutShippingAddress,
        contact_phone_param: selectedItemForCheckout.isDigital ? null : checkoutContactPhone
      });

      if (error) {
        console.error('Erro no RPC process_market_purchase:', error);
        addToast('Falha na compra: ' + error.message, 'error');
      } else {
        addToast(`🎉 Compra concluída! Adquiriu ${selectedItemForCheckout.name}`, 'success');
        
        // Refresh all local databases & dashboards
        await Promise.all([
          fetchWallet(),
          fetchMarketItems(),
          fetchPurchases(),
          fetchSales()
        ]);
        
        setSelectedItemForCheckout(null);
        setActiveTab('purchases');
      }
    } catch (err: any) {
      console.error('Exceção ao efetuar checkout:', err);
      addToast('Erro de conexão ou processamento.', 'error');
    } finally {
      setIsProcessingCheckout(false);
    }
  };

  // Filter & Search Items
  const filteredItems = marketItems.filter(item => {
    const matchesCategory = categoryFilter === 'all' || (item.displayCategory || item.category) === categoryFilter;
    const matchesSearch = item.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          item.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          item.seller.name.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  // Separate user items
  const userItems = marketItems.filter(item => item.seller.id === session?.user?.id);
  const totalUserSalesValue = salesRecords.reduce((acc, curr) => acc + curr.price, 0);

  return (
    <div className="max-w-7xl mx-auto px-4 font-[Inter] bg-[#0a0a0b] text-[#d7dadc] min-h-screen">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-12 py-8 border-b border-[#343536]">
        <div className="flex items-center gap-6">
          <div className="w-16 h-16 bg-[#1d9bf0]/10 rounded-sm flex items-center justify-center border border-[#1d9bf0]/20">
            <ShoppingBag size={32} className="text-[#1d9bf0]" />
          </div>
          <div>
            <h1 className="text-[15px] font-black uppercase tracking-widest text-white mb-2 italic">
              Mercado de Emigrantes
            </h1>
            <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest italic leading-relaxed">
              O ecossistema de soluções de apoio e serviços práticos da comunidade IMMIGRATION7.
            </p>
          </div>
        </div>
      </div>

      {/* Upper Grid: Wallet Tracker and Welcome Banner */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
        
        {/* Welcome and store introduction */}
        <div className="lg:col-span-2 bg-[#1a1a1b] border border-[#343536] p-6 rounded-sm flex flex-col justify-between relative overflow-hidden">
          <div className="absolute right-0 bottom-0 opacity-10 pointer-events-none translate-x-12 translate-y-12">
            <ShoppingBag size={240} className="text-[#1d9bf0]" />
          </div>
          <div className="relative z-10 space-y-2">
            <div className="flex items-center gap-2 text-[#1d9bf0] text-xs font-black uppercase tracking-widest italic">
              <Sparkles size={14} />
              <span>Mercado Central de Serviços e Guias</span>
            </div>
            <h1 className="text-xl md:text-2xl font-black text-white uppercase italic tracking-tight">
              MERCADO DE EMIGRANTES
            </h1>
            <p className="text-xs text-[#818384] max-w-xl leading-relaxed">
              O ecossistema de soluções de apoio e serviços práticos da comunidade <span className="text-[#1d9bf0] font-bold">IMMIGRATION7</span>. Adquira guias de mobilidade e imigração, agende consultorias de vistos, contrate serviços de tradução certificada de documentos, ou anuncie as suas próprias soluções profissionais utilizando a moeda simulada de apoio **EmigrantCoins (E)**.
            </p>
          </div>
          
          <div className="flex flex-wrap items-center gap-4 mt-6">
            <button 
              onClick={() => setActiveTab('browse')}
              className={cn(
                "px-4 py-2 border rounded-sm text-xs font-black uppercase tracking-widest transition-all",
                activeTab === 'browse' ? "bg-white text-black border-white" : "border-[#343536] hover:bg-[#272729] text-[#818384] hover:text-white"
              )}
            >
              Comprar Produtos
            </button>
            <button 
              onClick={() => setActiveTab('sell')}
              className={cn(
                "px-4 py-2 border rounded-sm text-xs font-black uppercase tracking-widest transition-all",
                activeTab === 'sell' ? "bg-white text-black border-white" : "border-[#343536] hover:bg-[#272729] text-[#818384] hover:text-white"
              )}
            >
              Anunciar Algo
            </button>
            <button 
              onClick={() => setActiveTab('my-shop')}
              className={cn(
                "px-4 py-2 border rounded-sm text-xs font-black uppercase tracking-widest transition-all",
                activeTab === 'my-shop' ? "bg-white text-black border-white" : "border-[#343536] hover:bg-[#272729] text-[#818384] hover:text-white"
              )}
            >
              Painel de Vendas
            </button>
          </div>
        </div>

        {/* Wallet Balance Tracker Card */}
        <div className="bg-[#1a1a1b] border border-[#1d9bf0]/30 shadow-lg p-6 rounded-sm flex flex-col justify-between relative overflow-hidden bg-gradient-to-br from-[#1a1a1b] to-[#1e1d15]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Wallet className="text-[#1d9bf0]" size={20} />
              <div>
                <span className="text-[9px] font-black uppercase tracking-widest text-[#1d9bf0]">Sua Carteira Digital</span>
                <h3 className="text-xs font-bold text-white uppercase italic">Moeda Social Ativa</h3>
              </div>
            </div>
            <div className="px-2 py-0.5 bg-[#1d9bf0]/10 text-[#1d9bf0] text-[8px] font-black tracking-widest uppercase rounded-sm border border-[#1d9bf0]/20">
              EmigrantCoins
            </div>
          </div>

          <div className="my-5">
            <div className="flex items-baseline gap-1.5">
              <span className="text-xs font-black text-[#1d9bf0] italic">E</span>
              <span className="text-3xl font-black text-white tracking-tighter italic">
                {walletBalance.toFixed(2)}
              </span>
            </div>
            <p className="text-[10px] text-[#818384] uppercase tracking-widest font-black mt-1">
              Equivalente simulado a saldo de consultorias
            </p>
          </div>

          <div className="space-y-2">
            <button 
              onClick={handleClaimFreeCoins}
              className="w-full py-2 bg-[#1d9bf0] hover:bg-[#1a8cd8] text-black text-center text-[10px] font-black uppercase tracking-widest rounded-sm transition-colors flex items-center justify-center gap-2"
            >
              <PlusCircle size={14} />
              <span>Resgatar Auxílio de E 250</span>
            </button>
            <button 
              onClick={() => setActiveTab('purchases')}
              className="w-full py-1.5 border border-[#343536] hover:bg-[#272729] text-[#818384] hover:text-white text-center text-[9px] font-black uppercase tracking-widest rounded-sm transition-colors"
            >
              Ver minhas compras ({purchasedItems.length})
            </button>
          </div>
        </div>
      </div>

      {/* Tabs Controller Block */}
      <div className="flex border-b border-[#343536] mb-6 overflow-x-auto whitespace-nowrap scrollbar-none">
        {[
          { id: 'browse', label: 'Explorar Mercado', icon: Store },
          { id: 'sell', label: 'Publicar Anúncio', icon: Plus },
          { id: 'my-shop', label: 'Meu Painel Vendedor', icon: TrendingUp },
          { id: 'purchases', label: 'Minhas Compras', icon: Package }
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={cn(
              "flex items-center gap-2 px-6 py-3 text-xs font-black uppercase tracking-widest border-b-2 transition-all shrink-0",
              activeTab === tab.id 
                ? "border-[#1d9bf0] text-[#1d9bf0] bg-[#1d9bf0]/5" 
                : "border-transparent text-[#818384] hover:text-white hover:bg-[#1a1a1b]/50"
            )}
          >
            <tab.icon size={15} />
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* RENDER TAB CONTENTS */}
      <AnimatePresence mode="wait">
        <motion.div
          key={activeTab}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.2 }}
        >
          {/* TAB 1: BROWSE PRODUCTS */}
          {activeTab === 'browse' && (
            <div className="space-y-6">
              
              {/* Filters header and search */}
              <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-4 flex flex-col md:flex-row gap-4 items-center justify-between shadow-md">
                <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
                  <span className="text-gray-400 text-xs font-bold flex items-center gap-1.5 bg-[#272729] px-3 py-1.5 rounded-sm border border-[#343536]">
                    <Filter size={13} className="text-[#1d9bf0]" />
                    {language === 'pt' ? 'Filtrar por:' : 'Filters:'}
                  </span>
                  
                  {/* Category Filter dropdown */}
                  <select 
                    value={categoryFilter} 
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="bg-[#1a1a1b] border border-[#343536] hover:border-gray-500 rounded-sm text-xs px-3 py-1.5 text-white focus:outline-none focus:ring-1 focus:ring-[#1d9bf0] cursor-pointer"
                  >
                    <option value="all">{language === 'pt' ? 'Todos os Produtos' : 'All Products'}</option>
                    {ECOMMERCE_CATEGORIES.map(cat => (
                      <option key={cat.id} value={cat.id}>{cat.label}</option>
                    ))}
                  </select>
                </div>

                {/* Search field */}
                <div className="relative w-full md:w-72">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
                  <input 
                    type="text" 
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={language === 'pt' ? 'Pesquisar itens, guias...' : 'Search items, guides...'}
                    className="w-full bg-[#1a1a1b] border border-[#343536] hover:border-gray-500 focus:border-[#1d9bf0] focus:outline-none rounded-sm text-xs pl-9 pr-3 py-1.5 text-white transition-all placeholder:text-gray-500"
                  />
                  {searchQuery && (
                    <button onClick={() => setSearchQuery('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white">
                      <X size={12} />
                    </button>
                  )}
                </div>
              </div>

              {/* Products list grid */}
              {isLoadingItems ? (
                <div className="text-center py-24 bg-[#1a1a1b] border border-[#343536] rounded-sm flex flex-col items-center justify-center">
                  <div className="w-10 h-10 border-4 border-[#1d9bf0] border-t-transparent rounded-full animate-spin mb-4" />
                  <p className="text-xs uppercase tracking-widest font-black text-[#818384]">Buscando anúncios reais no banco de dados...</p>
                </div>
              ) : filteredItems.length === 0 ? (
                <div className="text-center py-16 bg-[#1a1a1b] border border-[#343536] rounded-sm">
                  <ShoppingBag className="text-[#1d9bf0] mx-auto mb-4" size={32} />
                  <h3 className="text-sm font-black uppercase tracking-widest italic text-white mb-1">Nenhum produto encontrado</h3>
                  <p className="text-[10px] text-[#818384] uppercase tracking-widest font-black max-w-sm mx-auto mb-4">
                    Não encontramos resultados correspondentes ao seu filtro ou pesquisa atual.
                  </p>
                  <button
                    onClick={() => setActiveTab('sell')}
                    className="px-4 py-2 bg-white hover:bg-[#1d9bf0] text-black text-[10px] font-black uppercase tracking-widest rounded-sm transition-colors"
                  >
                    Seja o primeiro a publicar um anúncio!
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {filteredItems.map(item => (
                    <div 
                      key={item.id}
                      className="bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden flex flex-col justify-between group hover:border-[#1d9bf0]/40 transition-all shadow-md hover:shadow-[#1d9bf0]/5"
                    >
                      {/* Product image block */}
                      <div 
                        onClick={() => setSelectedItemDetail(item)}
                        className="h-48 bg-[#0a0a0b] relative overflow-hidden border-b border-[#343536] cursor-pointer"
                      >
                        <img 
                          src={item.image} 
                          alt={item.name} 
                          className="w-full h-full object-cover opacity-80 group-hover:opacity-100 group-hover:scale-105 transition-all duration-300"
                        />
                        <div className="absolute top-2 right-2 flex gap-1">
                          <span className={cn(
                            "px-2 py-0.5 text-[8px] font-black uppercase tracking-wider rounded-sm text-white",
                            item.isDigital ? "bg-blue-600/80" : "bg-[#1d9bf0]/80"
                          )}>
                            {item.isDigital ? 'Digital' : 'Físico'}
                          </span>
                          <span className="px-2 py-0.5 text-[8px] font-black uppercase tracking-wider rounded-sm bg-black/70 text-[#1d9bf0]">
                            ★ {item.rating}
                          </span>
                        </div>
                      </div>

                      {/* Content details */}
                      <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                        <div 
                          onClick={() => setSelectedItemDetail(item)}
                          className="space-y-1.5 cursor-pointer"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[8px] font-black uppercase tracking-widest text-[#818384]">
                              {getCategoryLabel(item.displayCategory, item.category)}
                            </span>
                            <span className="text-[10px] text-[#818384] font-bold">
                              {item.salesCount} vendas
                            </span>
                          </div>
                          
                          <h3 className="text-sm font-black text-white group-hover:text-[#1d9bf0] uppercase italic tracking-tight line-clamp-1 transition-colors">
                            {item.name}
                          </h3>
                          
                          <p className="text-[11px] text-[#818384] line-clamp-2 leading-relaxed">
                            {item.description}
                          </p>
                        </div>

                        {/* Price and Action row */}
                        <div className="pt-4 border-t border-[#343536] flex items-center justify-between mt-auto">
                          <div>
                            <span className="text-[9px] font-bold text-[#818384] uppercase tracking-wider block">Preço</span>
                            <div className="flex flex-col">
                              <div className="flex items-baseline gap-1">
                                {item.currency && item.currency !== 'E' ? (
                                  <>
                                    <span className="text-[10px] font-black text-[#1d9bf0] italic">
                                      {getCurrencyObj(item.currency).symbol}
                                    </span>
                                    <span className="text-lg font-black text-white italic tracking-tighter">
                                      {(item.price / getCurrencyObj(item.currency).rate).toFixed(2)}
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    <span className="text-[10px] font-black text-[#1d9bf0] italic">E</span>
                                    <span className="text-lg font-black text-white italic tracking-tighter">
                                      {item.price.toFixed(1)}
                                    </span>
                                  </>
                                )}
                              </div>
                              {item.currency && item.currency !== 'E' && (
                                <span className="text-[8px] text-[#818384] font-bold -mt-0.5">
                                  Equiv. E {item.price.toFixed(1)}
                                </span>
                              )}
                            </div>
                          </div>

                          {item.seller.id === session?.user.id ? (
                            <button 
                              disabled
                              className="px-3 py-1.5 bg-[#272729] text-[#818384] text-[9px] font-black uppercase tracking-widest rounded-sm border border-[#343536] cursor-not-allowed"
                            >
                              Seu Item
                            </button>
                          ) : (
                            <button 
                              onClick={() => handleOpenCheckout(item)}
                              className="px-4 py-2 bg-white text-black text-[9px] font-black uppercase tracking-widest rounded-sm hover:bg-[#1d9bf0] hover:text-black transition-all flex items-center gap-1.5"
                            >
                              <span>Adquirir</span>
                              <ArrowRight size={12} />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Footer Seller profile card */}
                      <div className="px-4 py-2 bg-[#151516] border-t border-[#343536] flex items-center justify-between text-[10px] text-[#818384]">
                        <div className="flex items-center gap-1.5 truncate">
                          <span className="shrink-0">Por:</span>
                          <span className="font-bold text-[#d7dadc] truncate">{item.seller.name}</span>
                          {item.seller.isVerified && (
                            <Check size={14} className="text-[#1d9bf0] shrink-0" />
                          )}
                        </div>
                        {item.seller.id === session?.user.id && (
                          <button 
                            onClick={(e) => handleRemoveItem(item.id, e)}
                            className="text-[#1d9bf0] hover:text-[#1d9bf0] p-1 rounded transition-colors shrink-0"
                            title="Remover produto anunciado"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: SELL ITEM FORM */}
          {activeTab === 'sell' && (
            <div className="max-w-2xl mx-auto bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden p-6">
              <div className="border-b border-[#343536] pb-4 mb-6">
                <div className="flex items-center gap-2 text-[#1d9bf0] text-xs font-bold uppercase tracking-widest italic">
                  <Store size={14} />
                  <span>Anunciar novo produto ou serviço</span>
                </div>
                <h2 className="text-md font-black text-white uppercase italic mt-1">CRIAR ANÚNCIO NO MERCADO DE EMIGRANTES</h2>
                <p className="text-[11px] text-[#818384] uppercase tracking-widest font-black mt-0.5">
                  Publique serviços, guias ou soluções de apoio e ganhe EmigrantCoins com o comércio entre emigrantes.
                </p>
              </div>

              <form onSubmit={handleCreateListing} className="space-y-5">
                
                {/* Item Name */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-white">
                    Nome do Item <span className="text-[#1d9bf0]">*</span>
                  </label>
                  <input 
                    type="text"
                    required
                    value={newItemName}
                    onChange={(e) => setNewItemName(e.target.value)}
                    placeholder="Ex: Sapatilhas Nike Air, iPhone 15 Pro, Blazer Slim, Vestido..."
                    className="w-full bg-[#272729] border border-[#343536] focus:border-[#1d9bf0] rounded-sm py-2 px-3 text-xs text-white outline-none transition-all"
                  />
                </div>

                {/* Grid Category & Price */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-white">
                      Categoria <span className="text-[#1d9bf0]">*</span>
                    </label>
                    <select 
                      value={newItemCategory}
                      onChange={(e) => setNewItemCategory(e.target.value)}
                      className="w-full bg-[#272729] border border-[#343536] focus:border-[#1d9bf0] rounded-sm py-2 px-3 text-xs text-white outline-none transition-all"
                    >
                      {ECOMMERCE_CATEGORIES.map(cat => (
                        <option key={cat.id} value={cat.id}>{cat.label}</option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-white">
                      Preço & Moeda <span className="text-[#1d9bf0]">*</span>
                    </label>
                    <div className="flex gap-2">
                      <select
                        value={newItemCurrency}
                        onChange={(e) => setNewItemCurrency(e.target.value)}
                        className="bg-[#272729] border border-[#343536] focus:border-[#1d9bf0] rounded-sm py-2 px-2 text-xs text-[#1d9bf0] font-black italic outline-none transition-all cursor-pointer"
                      >
                        {ECOMMERCE_CURRENCIES.map(cur => (
                          <option key={cur.id} value={cur.id} className="text-white bg-[#1a1a1b]">
                            {cur.symbol} ({cur.id})
                          </option>
                        ))}
                      </select>
                      <div className="relative flex-1">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#1d9bf0] font-black text-xs italic">
                          {getCurrencyObj(newItemCurrency).symbol}
                        </span>
                        <input 
                          type="number"
                          step="0.01"
                          min="0.01"
                          required
                          value={newItemPrice}
                          onChange={(e) => setNewItemPrice(e.target.value)}
                          placeholder="Ex: 45.00"
                          className="w-full bg-[#272729] border border-[#343536] focus:border-[#1d9bf0] rounded-sm py-2 pl-8 pr-3 text-xs text-white outline-none transition-all"
                        />
                      </div>
                    </div>
                    {newItemCurrency !== 'E' && newItemPrice && !isNaN(parseFloat(newItemPrice)) && (
                      <div className="text-[10px] text-[#1d9bf0]/80 font-bold flex items-center gap-1 mt-1">
                        <span>💡 Convertido para transação:</span>
                        <span className="font-black text-[#1d9bf0]">E {(parseFloat(newItemPrice) * getCurrencyObj(newItemCurrency).rate).toFixed(1)} EmigrantCoins</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Digital Item Checkbox */}
                <div className="flex items-center gap-3 bg-[#272729]/40 p-3 border border-[#343536] rounded-sm">
                  <input 
                    type="checkbox"
                    id="isDigital"
                    checked={isDigital}
                    onChange={(e) => setIsDigital(e.target.checked)}
                    className="w-4 h-4 text-[#1d9bf0] bg-[#272729] border-[#343536] rounded focus:ring-0"
                  />
                  <div className="text-left">
                    <label htmlFor="isDigital" className="text-[11px] font-black uppercase tracking-widest text-white cursor-pointer block">
                      Este é um item digital (eBook, link ou agendamento)?
                    </label>
                    <span className="text-[10px] text-[#818384] leading-relaxed block mt-0.5">
                      Itens digitais não exigem endereço de envio no momento do checkout e são ativados instantaneamente.
                    </span>
                  </div>
                </div>

                {/* Description */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-white">
                    Descrição Detalhada do Item <span className="text-[#1d9bf0]">*</span>
                  </label>
                  <textarea 
                    required
                    rows={4}
                    value={newItemDesc}
                    onChange={(e) => setNewItemDesc(e.target.value)}
                    placeholder="Descreva o produto ou serviço, prazos de entrega ou o que está incluído na consultoria..."
                    className="w-full bg-[#272729] border border-[#343536] focus:border-[#1d9bf0] rounded-sm py-2 px-3 text-xs text-white outline-none transition-all resize-none"
                  />
                </div>

                {/* Image Selection & Upload Section */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between border-b border-[#343536] pb-2">
                    <label className="text-[10px] font-black uppercase tracking-widest text-white">
                      Imagem de Capa do Anúncio <span className="text-[#1d9bf0]">*</span>
                    </label>
                    <div className="flex gap-2">
                      <button 
                        type="button"
                        onClick={() => setCustomImageActive(true)}
                        className={cn(
                          "text-[9px] font-black uppercase tracking-widest px-2.5 py-1 rounded-sm transition-colors",
                          customImageActive ? "bg-[#1d9bf0] text-black" : "text-[#818384] hover:text-black"
                        )}
                      >
                        Fazer Upload
                      </button>
                      <button 
                        type="button"
                        onClick={() => setCustomImageActive(false)}
                        className={cn(
                          "text-[9px] font-black uppercase tracking-widest px-2.5 py-1 rounded-sm transition-colors",
                          !customImageActive ? "bg-[#1d9bf0] text-black" : "text-[#818384] hover:text-black"
                        )}
                      >
                        Usar Preset
                      </button>
                    </div>
                  </div>

                  {customImageActive ? (
                    <div className="space-y-3">
                      {customImageUrl ? (
                        <div className="relative aspect-video rounded-sm overflow-hidden border border-[#343536] bg-[#1a1a1b]">
                          <img src={customImageUrl} alt="Capa carregada" className="w-full h-full object-cover" />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent flex items-end justify-between p-3">
                            <span className="text-[9px] font-black uppercase tracking-widest text-[#1d9bf0] bg-black/80 px-2.5 py-1 rounded-sm border border-[#1d9bf0]/20">
                              Upload concluído
                            </span>
                            <button
                              type="button"
                              onClick={() => setCustomImageUrl('')}
                              className="p-1.5 bg-[#1d9bf0] hover:bg-[#1d9bf0] text-black rounded transition-colors"
                              title="Remover imagem"
                            >
                              <X size={14} />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div
                          onDragEnter={handleDrag}
                          onDragOver={handleDrag}
                          onDragLeave={handleDrag}
                          onDrop={handleDrop}
                          className={cn(
                            "border-2 border-dashed rounded-sm p-8 text-center transition-all cursor-pointer flex flex-col items-center justify-center min-h-[160px]",
                            dragActive ? "border-[#1d9bf0] bg-[#1d9bf0]/5" : "border-[#343536] hover:border-[#818384] bg-[#272729]/30"
                          )}
                          onClick={() => document.getElementById('market-file-input')?.click()}
                        >
                          <input
                            type="file"
                            id="market-file-input"
                            className="hidden"
                            accept="image/*"
                            onChange={(e) => {
                              if (e.target.files && e.target.files[0]) {
                                handleFileUpload(e.target.files[0]);
                              }
                            }}
                          />
                          {isUploading ? (
                            <div className="flex flex-col items-center">
                              <div className="w-8 h-8 border-2 border-[#1d9bf0] border-t-transparent rounded-full animate-spin mb-3" />
                              <p className="text-[10px] font-black uppercase tracking-widest text-[#1d9bf0]">Enviando imagem...</p>
                            </div>
                          ) : (
                            <>
                              <Upload className="text-[#1d9bf0] mb-3" size={32} />
                              <p className="text-[11px] font-black uppercase tracking-widest text-white">
                                Arraste e solte a imagem de capa aqui
                              </p>
                              <p className="text-[9px] font-black uppercase tracking-widest text-[#818384] mt-1">
                                ou clique para selecionar do seu dispositivo
                              </p>
                              <p className="text-[8px] text-[#818384] uppercase tracking-widest font-bold mt-2">
                                PNG, JPG, JPEG ou WEBP (Máx. 5MB)
                              </p>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <p className="text-[9px] text-[#818384] uppercase tracking-widest font-black">Selecione um dos nossos modelos prontos de imagem:</p>
                      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                        {PRESET_IMAGES.map((img, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => {
                              setNewItemImage(img.url);
                              setCustomImageActive(false);
                            }}
                            className={cn(
                              "relative aspect-square rounded-sm overflow-hidden border bg-black group",
                              (!customImageActive && newItemImage === img.url) ? "border-[#1d9bf0]" : "border-[#343536] hover:border-[#818384]"
                            )}
                            title={img.name}
                          >
                            <img src={img.url} alt={img.name} className="w-full h-full object-cover opacity-60 group-hover:opacity-100 transition-opacity" />
                            {(!customImageActive && newItemImage === img.url) && (
                              <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                                <Check size={24} className="text-[#1d9bf0]" />
                              </div>
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Submit button */}
                <div className="pt-4 border-t border-[#343536] flex justify-end gap-3">
                  <button 
                    type="button"
                    onClick={() => setActiveTab('browse')}
                    className="px-4 py-2 bg-transparent hover:bg-[#272729] text-xs font-black uppercase tracking-widest rounded-sm text-[#818384] hover:text-white transition-all border border-transparent"
                  >
                    Cancelar
                  </button>
                  <button 
                    type="submit"
                    className="px-6 py-2.5 bg-white text-black hover:bg-[#1d9bf0] hover:text-black text-xs font-black uppercase tracking-widest rounded-sm transition-all"
                  >
                    Publicar Anúncio
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* TAB 3: SELLER DASHBOARD */}
          {activeTab === 'my-shop' && (
            <div className="space-y-6">
              
              {/* Seller metrics grid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
                
                <div className="bg-[#1a1a1b] border border-[#343536] p-5 rounded-sm">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[9px] font-black uppercase tracking-widest text-[#818384]">Total Anunciado</span>
                    <Store size={14} className="text-[#1d9bf0]" />
                  </div>
                  <h3 className="text-xl font-black text-white italic">{userItems.length} Itens</h3>
                  <p className="text-[10px] text-[#818384] font-black uppercase tracking-widest mt-1">Anúncios ativos no mercado</p>
                </div>

                <div className="bg-[#1a1a1b] border border-[#343536] p-5 rounded-sm">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[9px] font-black uppercase tracking-widest text-[#818384]">Vendas Efetuadas</span>
                    <ShoppingBag size={14} className="text-[#1d9bf0]" />
                  </div>
                  <h3 className="text-xl font-black text-white italic">{salesRecords.length} Pedidos</h3>
                  <p className="text-[10px] text-[#818384] font-black uppercase tracking-widest mt-1">Simulação de pedidos da comunidade</p>
                </div>

                <div className="bg-[#1a1a1b] border border-[#1d9bf0]/20 p-5 rounded-sm bg-gradient-to-br from-[#1a1a1b] to-[#1e1c15]">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[9px] font-black uppercase tracking-widest text-[#1d9bf0]">Ganhos de Loja</span>
                    <DollarSign size={14} className="text-[#1d9bf0]" />
                  </div>
                  <div className="flex items-baseline gap-1">
                    <span className="text-xs font-black text-[#1d9bf0] italic">E</span>
                    <h3 className="text-xl font-black text-white italic">{totalUserSalesValue.toFixed(1)}</h3>
                  </div>
                  <p className="text-[10px] text-[#818384] font-black uppercase tracking-widest mt-1">Volume faturado em EmigrantCoins</p>
                </div>
              </div>

              {/* Lower grid: Listings and Orders */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                
                {/* Active Listings Column */}
                <div className="bg-[#1a1a1b] border border-[#343536] p-5 rounded-sm flex flex-col justify-between">
                  <div>
                    <div className="border-b border-[#343536] pb-3 mb-4 flex items-center justify-between">
                      <h3 className="text-xs font-black text-white uppercase italic tracking-widest">Meus Anúncios Ativos</h3>
                      <button 
                        onClick={() => setActiveTab('sell')}
                        className="text-[9px] font-black text-[#1d9bf0] hover:underline uppercase tracking-widest flex items-center gap-1"
                      >
                        <Plus size={10} />
                        <span>Novo Item</span>
                      </button>
                    </div>

                    {userItems.length === 0 ? (
                      <div className="text-center py-12 text-[#818384]">
                        <p className="text-[11px] font-black uppercase tracking-widest italic">Você ainda não tem itens anunciados.</p>
                        <p className="text-[10px] uppercase tracking-wider mt-1 opacity-70">Publique seus serviços ou criações para aparecer aqui.</p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {userItems.map(item => (
                          <div key={item.id} className="p-3 bg-[#272729] border border-[#343536] rounded-sm flex gap-3 items-center justify-between">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-10 h-10 bg-[#1a1a1b] rounded-sm overflow-hidden shrink-0">
                                <img src={item.image} alt={item.name} className="w-full h-full object-cover" />
                              </div>
                              <div className="min-w-0">
                                <h4 className="text-[12px] font-black text-white uppercase italic truncate">{item.name}</h4>
                                <span className="text-[8px] font-black uppercase tracking-widest text-[#818384] block mt-0.5">
                                  {item.isDigital ? 'Digital' : 'Físico'} • {item.salesCount} vendas
                                </span>
                              </div>
                            </div>
                            <div className="flex items-center gap-3 shrink-0">
                              <div className="text-right">
                                <div className="flex items-baseline gap-0.5 justify-end">
                                  {item.currency && item.currency !== 'E' ? (
                                    <>
                                      <span className="text-[10px] font-black text-[#1d9bf0] italic">
                                        {getCurrencyObj(item.currency).symbol}
                                      </span>
                                      <span className="text-sm font-black text-white italic">
                                        {(item.price / getCurrencyObj(item.currency).rate).toFixed(2)}
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      <span className="text-[10px] font-black text-[#1d9bf0] italic">E</span>
                                      <span className="text-sm font-black text-white italic">{item.price.toFixed(1)}</span>
                                    </>
                                  )}
                                </div>
                                {item.currency && item.currency !== 'E' && (
                                  <div className="text-[7px] text-[#818384] font-bold">
                                    E {item.price.toFixed(1)}
                                  </div>
                                )}
                              </div>
                              <button 
                                onClick={(e) => handleRemoveItem(item.id, e)}
                                className="text-[#1d9bf0] hover:text-[#1d9bf0] p-1.5 bg-[#1a1a1b] rounded border border-[#343536] hover:border-[#1d9bf0]/20 transition-all"
                                title="Remover item"
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Simulated recent sales Column */}
                <div className="bg-[#1a1a1b] border border-[#343536] p-5 rounded-sm flex flex-col justify-between">
                  <div>
                    <div className="border-b border-[#343536] pb-3 mb-4">
                      <h3 className="text-xs font-black text-white uppercase italic tracking-widest">Histórico de Vendas</h3>
                    </div>

                    {salesRecords.length === 0 ? (
                      <div className="text-center py-12 text-[#818384]">
                        <p className="text-[11px] font-black uppercase tracking-widest italic">Nenhuma venda gerada ainda.</p>
                        <p className="text-[10px] uppercase tracking-wider mt-1 opacity-70">A comunidade simula a compra de seus itens listados.</p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {salesRecords.map(sale => (
                          <div key={sale.id} className="p-3 bg-[#272729] border border-[#343536] rounded-sm flex items-center justify-between text-xs">
                            <div className="text-left space-y-0.5">
                              <p className="font-black text-white uppercase italic">{sale.itemName}</p>
                              <p className="text-[10px] text-[#818384]">Por: <span className="font-bold text-white">{sale.buyerName}</span> • {sale.date}</p>
                            </div>
                            <div className="flex items-baseline gap-0.5 text-[#1d9bf0]">
                              <span className="text-[10px] font-black italic">+E</span>
                              <span className="text-sm font-black italic">{sale.price.toFixed(1)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: MY PURCHASES */}
          {activeTab === 'purchases' && (
            <div className="bg-[#1a1a1b] border border-[#343536] p-6 rounded-sm">
              <div className="border-b border-[#343536] pb-3 mb-6">
                <h3 className="text-sm font-black text-white uppercase italic tracking-widest">Meu Histórico de Compras</h3>
                <p className="text-[10px] text-[#818384] uppercase tracking-widest font-black mt-0.5">
                  Aceda aos seus guias digitais adquiridos e acompanhe seus pedidos físicos da comunidade.
                </p>
              </div>

              {isLoadingPurchases ? (
                <div className="text-center py-24 bg-[#1a1a1b] border border-[#343536] rounded-sm flex flex-col items-center justify-center">
                  <div className="w-10 h-10 border-4 border-[#1d9bf0] border-t-transparent rounded-full animate-spin mb-4" />
                  <p className="text-xs uppercase tracking-widest font-black text-[#818384]">Buscando seu histórico de compras no banco de dados...</p>
                </div>
              ) : purchasedItems.length === 0 ? (
                <div className="text-center py-16 text-[#818384]">
                  <Package className="text-[#1d9bf0] mx-auto mb-4" size={32} />
                  <h3 className="text-sm font-black uppercase tracking-widest italic text-white mb-1">Sem compras efetuadas</h3>
                  <p className="text-[10px] text-[#818384] uppercase tracking-widest font-black max-w-sm mx-auto">
                    Você ainda não comprou nada no Mercado de Emigrantes. Use seus EmigrantCoins simulados para desbloquear guias e serviços de imigração!
                  </p>
                  <button 
                    onClick={() => setActiveTab('browse')}
                    className="mt-6 px-5 py-2.5 bg-white text-black text-[10px] font-black uppercase tracking-widest rounded-sm hover:bg-[#1d9bf0] transition-colors"
                  >
                    Ir para o Mercado
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {purchasedItems.map(record => (
                    <div 
                      key={record.id}
                      className="p-4 bg-[#272729] border border-[#343536] hover:border-[#1d9bf0]/30 rounded-sm flex gap-4 transition-colors"
                    >
                      <div className="w-16 h-16 bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden shrink-0">
                        <img src={record.image} alt={record.itemName} className="w-full h-full object-cover" />
                      </div>
                      <div className="flex-1 min-w-0 flex flex-col justify-between">
                        <div className="text-left space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-sm bg-[#1d9bf0]/10 text-[#1d9bf0] border border-[#1d9bf0]/20 italic">
                              Adquirido
                            </span>
                            <span className="text-[10px] text-[#818384]">{record.date}</span>
                          </div>
                          <h4 className="text-[13px] font-black text-white uppercase italic truncate pt-1">{record.itemName}</h4>
                          <p className="text-[10px] text-[#818384]">Vendedor: <span className="font-bold text-[#d7dadc]">{record.sellerName}</span></p>
                        </div>

                        <div className="pt-3 border-t border-[#343536]/50 flex items-center justify-between mt-2">
                          <div className="flex items-baseline gap-0.5">
                            <span className="text-[9px] font-black text-[#1d9bf0] italic">E</span>
                            <span className="text-xs font-black text-white italic">{record.price.toFixed(1)}</span>
                          </div>

                          {record.isDigital ? (
                            <button 
                              onClick={() => {
                                alert(`💾 Download simulado do arquivo: ${record.itemName}.pdf iniciado com sucesso.`);
                                addToast('Guia baixado com sucesso!', 'success');
                              }}
                              className="px-3 py-1 bg-blue-600 hover:bg-blue-500 text-black text-[9px] font-black uppercase tracking-widest rounded-sm transition-colors flex items-center gap-1"
                            >
                              <Download size={11} />
                              <span>Baixar Guia</span>
                            </button>
                          ) : (
                            <div className="flex items-center gap-1 text-[9px] font-black uppercase tracking-widest text-[#1d9bf0]">
                              <Package size={11} />
                              <span>Em Trânsito</span>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </motion.div>
      </AnimatePresence>

      {/* CHECKOUT MODAL */}
      <AnimatePresence>
        {selectedItemForCheckout && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedItemForCheckout(null)}
              className="absolute inset-0 bg-black/85 backdrop-blur-sm"
            />
            
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-md bg-[#1a1a1b] border border-[#343536] rounded-sm shadow-2xl overflow-hidden text-left flex flex-col"
            >
              {/* Checkout Header */}
              <div className="p-4 border-b border-[#343536] flex items-center justify-between bg-[#1d1d1e]">
                <div className="flex items-center gap-2">
                  <CreditCard size={16} className="text-[#1d9bf0]" />
                  <h3 className="text-xs font-black text-white uppercase italic tracking-widest">Confirmar Pagamento</h3>
                </div>
                <button 
                  onClick={() => setSelectedItemForCheckout(null)}
                  className="p-1.5 hover:bg-[#272729] rounded text-[#818384] hover:text-white transition-colors"
                >
                  <X size={14} />
                </button>
              </div>

              {/* Product Brief */}
              <div className="p-4 bg-[#030303] border-b border-[#343536] flex gap-3 items-center">
                <div className="w-14 h-14 bg-[#1a1a1b] rounded-sm overflow-hidden border border-[#343536] shrink-0">
                  <img src={selectedItemForCheckout.image} alt={selectedItemForCheckout.name} className="w-full h-full object-cover" />
                </div>
                <div className="min-w-0">
                  <span className="text-[8px] font-black uppercase tracking-widest text-[#818384]">
                    {selectedItemForCheckout.isDigital ? 'Produto Digital' : 'Produto Físico'}
                  </span>
                  <h4 className="text-[13px] font-black text-white uppercase italic truncate">{selectedItemForCheckout.name}</h4>
                  <p className="text-[10px] text-[#818384] truncate">Por: {selectedItemForCheckout.seller.name}</p>
                </div>
              </div>

              {/* Checkout Inputs (Address for Physical Item) */}
              <div className="p-5 space-y-4">
                {!selectedItemForCheckout.isDigital ? (
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-white">
                        Endereço de Entrega <span className="text-[#1d9bf0]">*</span>
                      </label>
                      <input 
                        type="text"
                        required
                        value={checkoutShippingAddress}
                        onChange={(e) => setCheckoutShippingAddress(e.target.value)}
                        placeholder="Rua, número, cidade e país"
                        className="w-full bg-[#272729] border border-[#343536] focus:border-[#1d9bf0] rounded-sm py-2 px-3 text-xs text-white outline-none transition-all"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-white">
                        Telefone de Contacto <span className="text-[#1d9bf0]">*</span>
                      </label>
                      <input 
                        type="tel"
                        required
                        value={checkoutContactPhone}
                        onChange={(e) => setCheckoutContactPhone(e.target.value)}
                        placeholder="+351 912 345 678"
                        className="w-full bg-[#272729] border border-[#343536] focus:border-[#1d9bf0] rounded-sm py-2 px-3 text-xs text-white outline-none transition-all"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="bg-blue-900/10 border border-blue-900/30 p-3 rounded-sm flex gap-3 text-left">
                    <Award size={18} className="text-blue-500 shrink-0 mt-0.5" />
                    <div className="text-[11px] leading-relaxed text-[#818384]">
                      <span className="font-bold text-white block">Ativação Instantânea!</span>
                      Como se trata de um produto/serviço digital, estará disponível imediatamente no seu histórico após a confirmação do pagamento.
                    </div>
                  </div>
                )}

                {/* Ledger / Price Breakdowns */}
                <div className="p-3 bg-[#272729]/50 border border-[#343536] rounded-sm space-y-2">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[#818384] uppercase font-black">Preço do Produto</span>
                    <span className="font-bold text-white">
                      {selectedItemForCheckout.currency && selectedItemForCheckout.currency !== 'E' ? (
                        `${formatPriceInCurrency(selectedItemForCheckout.price, selectedItemForCheckout.currency)} (E ${selectedItemForCheckout.price.toFixed(1)})`
                      ) : (
                        `E ${selectedItemForCheckout.price.toFixed(1)}`
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[#818384] uppercase font-black">Taxa de Rede (Panfilo)</span>
                    <span className="font-bold text-[#1d9bf0]">GRÁTIS</span>
                  </div>
                  <div className="h-[1px] bg-[#343536] my-1" />
                  <div className="flex justify-between text-xs">
                    <span className="text-white font-black uppercase italic">Total a Debitar</span>
                    <span className="font-black text-[#1d9bf0] italic">E {selectedItemForCheckout.price.toFixed(1)}</span>
                  </div>
                </div>

                {/* Wallet Balance Check */}
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#818384] uppercase font-black">Seu saldo atual:</span>
                  <span className="font-black text-white">E {walletBalance.toFixed(2)}</span>
                </div>
              </div>

              {/* Checkout Actions */}
              <div className="p-4 border-t border-[#343536] flex justify-end gap-3 bg-[#1d1d1e]">
                <button 
                  type="button"
                  onClick={() => setSelectedItemForCheckout(null)}
                  className="px-4 py-2 bg-transparent hover:bg-[#272729] text-xs font-black uppercase tracking-widest rounded-sm text-[#818384] hover:text-white transition-all"
                >
                  Cancelar
                </button>
                <button 
                  onClick={handleProcessPurchase}
                  disabled={isProcessingCheckout}
                  className="px-6 py-2.5 bg-[#1d9bf0] text-black hover:bg-[#1a8cd8] font-black uppercase text-xs tracking-widest rounded-sm transition-all flex items-center justify-center gap-2"
                >
                  {isProcessingCheckout ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-black border-t-transparent rounded-full animate-spin" />
                      <span>Processando...</span>
                    </>
                  ) : (
                    <span>Confirmar Compra</span>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ITEM DETAIL MODAL */}
      <AnimatePresence>
        {selectedItemDetail && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedItemDetail(null)}
              className="absolute inset-0 bg-black/85 backdrop-blur-sm"
            />
            
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-xl bg-[#1a1a1b] border border-[#343536] rounded-sm shadow-2xl overflow-hidden text-left flex flex-col max-h-[90vh]"
            >
              {/* Detail Header */}
              <div className="p-4 border-b border-[#343536] flex items-center justify-between bg-[#1d1d1e] shrink-0">
                <div className="flex items-center gap-2">
                  <ShoppingBag size={16} className="text-[#1d9bf0]" />
                  <h3 className="text-xs font-black text-white uppercase italic tracking-widest">Detalhes do Anúncio</h3>
                </div>
                <button 
                  onClick={() => setSelectedItemDetail(null)}
                  className="p-1.5 hover:bg-[#272729] rounded text-[#818384] hover:text-white transition-colors"
                >
                  <X size={14} />
                </button>
              </div>

              {/* Detail Content (Scrollable) */}
              <div className="p-0 overflow-y-auto flex-1 scrollbar-none">
                {/* Hero Product Image */}
                <div className="relative aspect-video bg-[#0a0a0b] border-b border-[#343536]">
                  <img src={selectedItemDetail.image} alt={selectedItemDetail.name} className="w-full h-full object-cover" />
                  <div className="absolute top-3 left-3 flex gap-1.5">
                    <span className={cn(
                      "px-2.5 py-1 text-[8px] font-black uppercase tracking-wider rounded-sm text-white shadow-lg",
                      selectedItemDetail.isDigital ? "bg-blue-600/95" : "bg-[#1d9bf0]/95"
                    )}>
                      {selectedItemDetail.isDigital ? 'Produto Digital' : 'Produto Físico'}
                    </span>
                    <span className="px-2.5 py-1 text-[8px] font-black uppercase tracking-wider rounded-sm bg-black/90 text-[#1d9bf0] shadow-lg border border-[#1d9bf0]/20">
                      ★ {selectedItemDetail.rating}
                    </span>
                  </div>
                </div>

                {/* Main information card */}
                <div className="p-5 space-y-5">
                  <div className="space-y-2">
                    <span className="text-[9px] font-black uppercase tracking-widest text-[#1d9bf0] bg-[#1d9bf0]/10 px-2.5 py-1 rounded-sm border border-[#1d9bf0]/20 inline-block">
                      {getCategoryLabel(selectedItemDetail.displayCategory, selectedItemDetail.category)}
                    </span>
                    <h2 className="text-lg font-black text-white uppercase italic tracking-tight leading-snug">
                      {selectedItemDetail.name}
                    </h2>
                    <div className="flex items-center gap-4 text-[10px] text-[#818384] font-black uppercase tracking-wider">
                      <span>{selectedItemDetail.salesCount} vendas</span>
                      <span>•</span>
                      <span>Classificação: {selectedItemDetail.rating} de 5 ★</span>
                    </div>
                  </div>

                  {/* Price Banner */}
                  <div className="p-3 bg-[#0d0d0e] border border-[#343536] rounded-sm flex items-center justify-between">
                    <div>
                      <span className="text-[9px] font-bold text-[#818384] uppercase tracking-wider block">Preço de Venda</span>
                      {selectedItemDetail.currency && selectedItemDetail.currency !== 'E' ? (
                        <div className="space-y-0.5">
                          <div className="flex items-baseline gap-1 mt-0.5">
                            <span className="text-xs font-black text-[#1d9bf0] italic">
                              {getCurrencyObj(selectedItemDetail.currency).symbol}
                            </span>
                            <span className="text-2xl font-black text-white italic tracking-tighter">
                              {(selectedItemDetail.price / getCurrencyObj(selectedItemDetail.currency).rate).toFixed(2)}
                            </span>
                            <span className="text-[10px] text-[#818384] uppercase tracking-widest font-black ml-1">
                              {getCurrencyObj(selectedItemDetail.currency).label.split(' (')[0]}
                            </span>
                          </div>
                          <div className="text-[10px] text-[#818384] font-bold">
                            Equivalente a <span className="text-[#1d9bf0]">E {selectedItemDetail.price.toFixed(1)}</span> EmigrantCoins
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-baseline gap-1 mt-0.5">
                          <span className="text-xs font-black text-[#1d9bf0] italic">E</span>
                          <span className="text-2xl font-black text-white italic tracking-tighter">
                            {selectedItemDetail.price.toFixed(1)}
                          </span>
                          <span className="text-[10px] text-[#818384] uppercase tracking-widest font-black ml-1">EmigrantCoins</span>
                        </div>
                      )}
                    </div>
                    <div className="text-right text-[10px] text-[#818384]">
                      <span className="font-bold text-[#1d9bf0] block">Taxas</span>
                      Sem custos ocultos
                    </div>
                  </div>

                  {/* Description Box */}
                  <div className="space-y-1.5">
                    <h4 className="text-[10px] font-black uppercase tracking-widest text-white border-b border-[#343536] pb-1">
                      Descrição do Produto / Serviço
                    </h4>
                    <p className="text-xs text-[#818384] leading-relaxed whitespace-pre-line pt-1">
                      {selectedItemDetail.description}
                    </p>
                  </div>

                  {/* Seller info */}
                  <div className="space-y-1.5 pt-1">
                    <h4 className="text-[10px] font-black uppercase tracking-widest text-white border-b border-[#343536] pb-1">
                      Informações do Vendedor
                    </h4>
                    <div className="flex items-center justify-between pt-2">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 bg-[#272729] rounded-full border border-[#343536] flex items-center justify-center font-black text-white text-xs uppercase">
                          {selectedItemDetail.seller.name.charAt(0)}
                        </div>
                        <div>
                          <div className="flex items-center gap-1">
                            <span className="text-xs font-bold text-white leading-none">{selectedItemDetail.seller.name}</span>
                            {selectedItemDetail.seller.isVerified && (
                              <Check size={14} className="text-[#1d9bf0]" />
                            )}
                          </div>
                          <span className="text-[9px] text-[#818384] uppercase tracking-widest font-bold">Vendedor Registado</span>
                        </div>
                      </div>
                      
                      {selectedItemDetail.seller.isVerified && (
                        <span className="text-[8px] font-black uppercase tracking-widest text-[#1d9bf0] bg-[#1d9bf0]/5 px-2 py-1 rounded-sm border border-[#1d9bf0]/20">
                          ✓ Verificado pela Equipe
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Detail Actions */}
              <div className="p-4 border-t border-[#343536] flex justify-between items-center bg-[#1d1d1e] shrink-0">
                <button 
                  type="button"
                  onClick={() => setSelectedItemDetail(null)}
                  className="px-4 py-2 bg-transparent hover:bg-[#272729] text-xs font-black uppercase tracking-widest rounded-sm text-[#818384] hover:text-white transition-all"
                >
                  Fechar
                </button>
                
                {selectedItemDetail.seller.id === session?.user?.id ? (
                  <button 
                    disabled
                    className="px-6 py-2.5 bg-[#272729] text-[#818384] text-xs font-black uppercase tracking-widest rounded-sm border border-[#343536] cursor-not-allowed"
                  >
                    Seu Anúncio
                  </button>
                ) : (
                  <button 
                    onClick={() => {
                      setSelectedItemDetail(null);
                      handleOpenCheckout(selectedItemDetail);
                    }}
                    className="px-6 py-2.5 bg-[#1d9bf0] text-black hover:bg-[#1a8cd8] font-black uppercase text-xs tracking-widest rounded-sm transition-all flex items-center gap-1.5 shadow-md shadow-md"
                  >
                    <span>
                      Adquirir por {selectedItemDetail.currency && selectedItemDetail.currency !== 'E' ? (
                        formatPriceInCurrency(selectedItemDetail.price, selectedItemDetail.currency)
                      ) : (
                        `E ${selectedItemDetail.price.toFixed(1)}`
                      )}
                    </span>
                    <ArrowRight size={13} />
                  </button>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
