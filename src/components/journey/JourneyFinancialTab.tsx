import React from 'react';
import { motion } from 'framer-motion';
import { Wallet, ArrowDownRight, DollarSign, Activity, AlertCircle, Plus, Trash2, Clock } from 'lucide-react';
import { cn } from '../../lib/utils';
import { format, parseISO } from 'date-fns';
import { supabase } from '../../lib/supabase';

interface JourneyFinancialTabProps {
  profile: any;
  expenses: any[];
  income: any[];
  setIncome: React.Dispatch<React.SetStateAction<any[]>>;
  totalSpent: number;
  currentBalance: number;
  handleAddIncome: () => void;
  handleAddExpense: () => void;
  handleDeleteExpense: (id: string) => void;
  setActiveGuide: (guide: string | null) => void;
  t: (key: string) => string;
}

export const JourneyFinancialTab: React.FC<JourneyFinancialTabProps> = ({
  profile,
  expenses,
  income,
  setIncome,
  totalSpent,
  currentBalance,
  handleAddIncome,
  handleAddExpense,
  handleDeleteExpense,
  setActiveGuide,
  t
}) => {
  return (
    <motion.div 
      key="financial"
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
      className="space-y-10"
    >
      {/* Financial Summary - Clean Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 shadow-xl shadow-black/20 group hover:border-[#1d9bf0]/40 transition-all">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-9 h-9 rounded-sm bg-[#1d9bf0]/10 flex items-center justify-center text-[#1d9bf0] border border-[#1d9bf0]/20 group-hover:bg-[#1d9bf0] group-hover:text-white transition-all">
               <Wallet size={16} />
            </div>
            <p className="text-[9px] font-black text-[#818384] uppercase tracking-widest italic">{t('initialBudget')}</p>
          </div>
          <p className="text-2xl font-black tracking-tight text-white italic">
            {(profile?.initial_budget || 0).toLocaleString('pt-BR', { 
              style: 'currency', 
              currency: profile?.budget_currency || 'USD' 
            })}
          </p>
        </div>
        <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 shadow-xl shadow-black/20 group hover:border-[#1d9bf0]/40 transition-all">
           <div className="flex items-center gap-3 mb-4">
            <div className="w-9 h-9 rounded-sm bg-[#1d9bf0]/10 flex items-center justify-center text-[#1d9bf0] border border-[#1d9bf0]/20 group-hover:bg-[#1d9bf0] group-hover:text-white transition-all">
               <ArrowDownRight size={16} />
            </div>
            <p className="text-[9px] font-black text-[#818384] uppercase tracking-widest italic">{t('totalSpent')}</p>
          </div>
          <p className="text-2xl font-black tracking-tight text-[#818384] italic">{totalSpent.toLocaleString('pt-BR', { style: 'currency', currency: 'USD' })}</p>
        </div>
        <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 shadow-xl shadow-black/20 group hover:border-[#1d9bf0]/40 transition-all">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-9 h-9 rounded-sm bg-[#1d9bf0]/10 flex items-center justify-center text-[#1d9bf0] border border-[#1d9bf0]/20 group-hover:bg-[#1d9bf0] group-hover:text-white transition-all">
               <DollarSign size={16} />
            </div>
            <p className="text-[9px] font-black text-[#818384] uppercase tracking-widest italic">{t('currentBalance')}</p>
          </div>
          <p className={cn(
            "text-2xl font-black tracking-tight italic",
            currentBalance < 0 ? "text-[#1d9bf0]" : "text-[#1d9bf0]"
          )}>{currentBalance.toLocaleString('pt-BR', { style: 'currency', currency: 'USD' })}</p>
        </div>
      </div>

      {/* Transactions List - Elegant Dark Style */}
      <section className="bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden shadow-xl shadow-black/30">
        <div className="p-6 border-b border-[#343536] flex items-center justify-between bg-[#030303]/30">
          <h3 className="text-xs font-black flex items-center gap-3 uppercase tracking-widest text-white italic">
            <Activity size={16} className="text-[#1d9bf0]" /> {t('financialTransactions')}
            <button onClick={() => setActiveGuide('financial')} className="text-[#818384] hover:text-white transition-colors">
              <AlertCircle size={12} />
            </button>
          </h3>
          <div className="flex gap-3">
            <button 
              onClick={handleAddIncome}
              className="flex items-center gap-2 px-5 py-2.5 bg-[#1d9bf0] border border-[#1d9bf0]/20 text-black text-[9px] font-black uppercase tracking-widest rounded-sm hover:opacity-90 transition-all shadow-lg shadow-md transform active:scale-95 italic"
            >
              <Plus size={12} /> {t('addIncome')}
            </button>
            <button 
              onClick={handleAddExpense}
              className="flex items-center gap-2 px-5 py-2.5 bg-[#1d9bf0] border border-[#1d9bf0]/20 text-black text-[9px] font-black uppercase tracking-widest rounded-sm hover:opacity-90 transition-all shadow-lg shadow-md transform active:scale-95 italic"
            >
              <Plus size={12} /> {t('addExpense')}
            </button>
          </div>
        </div>
        
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 p-6 bg-[#030303]/40">
          {/* Income Items */}
          {income.map((inc) => (
            <div key={inc.id} className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-5 hover:border-[#1d9bf0]/40 transition-all flex flex-col justify-between shadow-xl relative overflow-hidden group">
              <div className="absolute top-0 left-0 w-1 h-full bg-[#1d9bf0] opacity-50 group-hover:opacity-100 transition-opacity" />
              <div>
                <div className="flex justify-between items-start mb-3">
                  <span className="px-2.5 py-1 bg-[#1d9bf0]/10 text-[#1d9bf0] text-[8px] font-black uppercase tracking-widest rounded-sm border border-[#1d9bf0]/20 italic">{t('income')}</span>
                  <button 
                    onClick={async () => {
                      try {
                        const { error } = await supabase.from('journey_expenses').delete().eq('id', inc.id);
                        if (error) throw error;
                        setIncome(income.filter(i => i.id !== inc.id));
                      } catch (err) {
                        console.error('Error deleting income:', err);
                      }
                    }}
                    className="p-1.5 text-[#818384] hover:text-[#1d9bf0] hover:bg-[#1d9bf0]/10 rounded-sm transition-all"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
                <p className="text-xs font-black uppercase tracking-widest text-white mb-1.5 line-clamp-1 italic">{inc.description}</p>
                <p className="text-[9px] text-[#818384] font-black uppercase tracking-widest flex items-center gap-1.5 italic">
                   <Clock size={10} /> {format(parseISO(inc.date), 'dd/MM/yyyy')}
                </p>
              </div>
              <p className="text-lg font-black tracking-widest mt-5 text-[#1d9bf0] italic">+{Number(inc.amount).toLocaleString('pt-BR', { style: 'currency', currency: 'USD' })}</p>
            </div>
          ))}

          {/* Expense Items */}
          {expenses.map((exp) => (
            <div key={exp.id} className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-5 hover:border-[#1d9bf0]/40 transition-all flex flex-col justify-between shadow-xl relative overflow-hidden group">
              <div className="absolute top-0 left-0 w-1 h-full bg-[#1d9bf0] opacity-50 group-hover:opacity-100 transition-opacity" />
              <div>
                <div className="flex justify-between items-start mb-3">
                  <span className="px-2.5 py-1 bg-[#030303] text-[#818384] text-[8px] font-black uppercase tracking-widest rounded-sm border border-[#343536] italic">{exp.category}</span>
                  <button 
                    onClick={() => handleDeleteExpense(exp.id)}
                    className="p-1.5 text-[#818384] hover:text-[#1d9bf0] hover:bg-[#1d9bf0]/10 rounded-sm transition-all"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
                <p className="text-xs font-black uppercase tracking-widest text-white mb-1.5 line-clamp-1 italic">{exp.description}</p>
                <p className="text-[9px] text-[#818384] font-black uppercase tracking-widest flex items-center gap-1.5 italic">
                   <Clock size={10} /> {format(parseISO(exp.date), 'dd/MM/yyyy')}
                </p>
              </div>
              <p className="text-lg font-black tracking-widest mt-5 text-white italic">-{Number(exp.amount).toLocaleString('pt-BR', { style: 'currency', currency: 'USD' })}</p>
            </div>
          ))}
          {(expenses.length === 0 && income.length === 0) && (
            <div className="col-span-full py-16 text-center bg-[#030303]/40 border border-[#343536] rounded-sm shadow-xl shadow-black/10">
               <Activity className="mx-auto text-[#818384] mb-4" size={24} />
               <p className="text-[9px] text-[#818384] font-black uppercase tracking-widest italic">Nenhum registro financeiro encontrado</p>
            </div>
          )}
        </div>
      </section>
    </motion.div>
  );
};
