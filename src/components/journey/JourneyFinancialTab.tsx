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
        <div className="bg-surface border border-border rounded-sm p-6 shadow-xl shadow-black/20 group hover:border-accent/40 transition-all">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-9 h-9 rounded-sm bg-accent/10 flex items-center justify-center text-accent border border-accent/20 group-hover:bg-accent group-hover:text-foreground transition-all">
               <Wallet size={16} />
            </div>
            <p className="text-[9px] font-semibold text-muted-foreground">{t('initialBudget')}</p>
          </div>
          <p className="text-2xl font-semibold tracking-tight text-foreground">
            {(profile?.initial_budget || 0).toLocaleString('pt-BR', { 
              style: 'currency', 
              currency: profile?.budget_currency || 'USD' 
            })}
          </p>
        </div>
        <div className="bg-surface border border-border rounded-sm p-6 shadow-xl shadow-black/20 group hover:border-accent/40 transition-all">
           <div className="flex items-center gap-3 mb-4">
            <div className="w-9 h-9 rounded-sm bg-accent/10 flex items-center justify-center text-accent border border-accent/20 group-hover:bg-accent group-hover:text-foreground transition-all">
               <ArrowDownRight size={16} />
            </div>
            <p className="text-[9px] font-semibold text-muted-foreground">{t('totalSpent')}</p>
          </div>
          <p className="text-2xl font-semibold tracking-tight text-muted-foreground">{totalSpent.toLocaleString('pt-BR', { style: 'currency', currency: 'USD' })}</p>
        </div>
        <div className="bg-surface border border-border rounded-sm p-6 shadow-xl shadow-black/20 group hover:border-accent/40 transition-all">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-9 h-9 rounded-sm bg-accent/10 flex items-center justify-center text-accent border border-accent/20 group-hover:bg-accent group-hover:text-foreground transition-all">
               <DollarSign size={16} />
            </div>
            <p className="text-[9px] font-semibold text-muted-foreground">{t('currentBalance')}</p>
          </div>
          <p className={cn(
            "text-2xl font-semibold tracking-tight",
            currentBalance < 0 ? "text-accent" : "text-accent"
          )}>{currentBalance.toLocaleString('pt-BR', { style: 'currency', currency: 'USD' })}</p>
        </div>
      </div>

      {/* Transactions List - Elegant Dark Style */}
      <section className="bg-surface border border-border rounded-sm overflow-hidden shadow-xl shadow-black/30">
        <div className="p-6 border-b border-border flex items-center justify-between bg-background/30">
          <h3 className="text-xs font-semibold flex items-center gap-3 text-foreground">
            <Activity size={16} className="text-accent" /> {t('financialTransactions')}
            <button onClick={() => setActiveGuide('financial')} className="text-muted-foreground hover:text-foreground transition-colors">
              <AlertCircle size={12} />
            </button>
          </h3>
          <div className="flex gap-3">
            <button 
              onClick={handleAddIncome}
              className="flex items-center gap-2 px-5 py-2.5 bg-accent border border-accent/20 text-accent-foreground text-[9px] font-semibold rounded-sm hover:opacity-90 transition-all shadow-lg shadow-md transform active:scale-95"
            >
              <Plus size={12} /> {t('addIncome')}
            </button>
            <button 
              onClick={handleAddExpense}
              className="flex items-center gap-2 px-5 py-2.5 bg-accent border border-accent/20 text-accent-foreground text-[9px] font-semibold rounded-sm hover:opacity-90 transition-all shadow-lg shadow-md transform active:scale-95"
            >
              <Plus size={12} /> {t('addExpense')}
            </button>
          </div>
        </div>
        
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 p-6 bg-background/40">
          {/* Income Items */}
          {income.map((inc) => (
            <div key={inc.id} className="bg-surface border border-border rounded-sm p-5 hover:border-accent/40 transition-all flex flex-col justify-between shadow-xl relative overflow-hidden group">
              <div className="absolute top-0 left-0 w-1 h-full bg-accent opacity-50 group-hover:opacity-100 transition-opacity" />
              <div>
                <div className="flex justify-between items-start mb-3">
                  <span className="px-2.5 py-1 bg-accent/10 text-accent text-[8px] font-semibold rounded-sm border border-accent/20">{t('income')}</span>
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
                    className="p-1.5 text-muted-foreground hover:text-accent hover:bg-accent/10 rounded-sm transition-all"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
                <p className="text-xs font-semibold text-foreground mb-1.5 line-clamp-1">{inc.description}</p>
                <p className="text-[9px] text-muted-foreground font-semibold flex items-center gap-1.5">
                   <Clock size={10} /> {format(parseISO(inc.date), 'dd/MM/yyyy')}
                </p>
              </div>
              <p className="text-lg font-semibold mt-5 text-accent">+{Number(inc.amount).toLocaleString('pt-BR', { style: 'currency', currency: 'USD' })}</p>
            </div>
          ))}

          {/* Expense Items */}
          {expenses.map((exp) => (
            <div key={exp.id} className="bg-surface border border-border rounded-sm p-5 hover:border-accent/40 transition-all flex flex-col justify-between shadow-xl relative overflow-hidden group">
              <div className="absolute top-0 left-0 w-1 h-full bg-accent opacity-50 group-hover:opacity-100 transition-opacity" />
              <div>
                <div className="flex justify-between items-start mb-3">
                  <span className="px-2.5 py-1 bg-background text-muted-foreground text-[8px] font-semibold rounded-sm border border-border">{exp.category}</span>
                  <button 
                    onClick={() => handleDeleteExpense(exp.id)}
                    className="p-1.5 text-muted-foreground hover:text-accent hover:bg-accent/10 rounded-sm transition-all"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
                <p className="text-xs font-semibold text-foreground mb-1.5 line-clamp-1">{exp.description}</p>
                <p className="text-[9px] text-muted-foreground font-semibold flex items-center gap-1.5">
                   <Clock size={10} /> {format(parseISO(exp.date), 'dd/MM/yyyy')}
                </p>
              </div>
              <p className="text-lg font-semibold mt-5 text-foreground">-{Number(exp.amount).toLocaleString('pt-BR', { style: 'currency', currency: 'USD' })}</p>
            </div>
          ))}
          {(expenses.length === 0 && income.length === 0) && (
            <div className="col-span-full py-16 text-center bg-background/40 border border-border rounded-sm shadow-xl shadow-black/10">
               <Activity className="mx-auto text-muted-foreground mb-4" size={24} />
               <p className="text-[9px] text-muted-foreground font-semibold">Nenhum registro financeiro encontrado</p>
            </div>
          )}
        </div>
      </section>
    </motion.div>
  );
};
