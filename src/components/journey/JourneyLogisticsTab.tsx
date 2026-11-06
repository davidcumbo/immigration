import React from 'react';
import { motion } from 'motion/react';
import { Briefcase, MapPin, Shield } from 'lucide-react';
import { AddRow, ChecklistRow, TopicRow } from './JourneyRows';

interface JourneyLogisticsTabProps {
  packingList: any[];
  handleAddPackingItem: () => void;
  handleTogglePackingItem: (item: any) => Promise<void>;
  arrivalChecklist: any[];
  handleAddArrivalStep: () => void;
  handleToggleArrivalStep: (step: any) => Promise<void>;
  emergencyContacts: any[];
  handleAddEmergencyContact: () => void;
  /** The open screen (`?screen=`): null is the tool's list; 'packing', 'arrival' and 'contacts' are the three lists. */
  screen: string | null;
  onOpenScreen: (screen: string) => void;
  t: (key: string) => string;
}

export const JourneyLogisticsTab: React.FC<JourneyLogisticsTabProps> = ({
  packingList,
  handleAddPackingItem,
  handleTogglePackingItem,
  arrivalChecklist,
  handleAddArrivalStep,
  handleToggleArrivalStep,
  emergencyContacts,
  handleAddEmergencyContact,
  screen,
  onOpenScreen,
  t
}) => {
  const packed = packingList.filter((item) => item.is_packed).length;
  const arrived = arrivalChecklist.filter((step) => step.is_completed).length;
  return (
    <motion.div
      key="logistics"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
    >
      {screen === null && (
        <div className="ui-list-page">
          <section>
            <h2 className="ui-list-heading">{t('journeyYourLists')}</h2>
            <nav className="ui-card" aria-label={t('journeyYourLists')}>
              <TopicRow icon={Briefcase} label={t('packingList')} value={`${packed}/${packingList.length}`} onOpen={() => onOpenScreen('packing')} />
              <TopicRow icon={MapPin} label={t('arrivalChecklist')} value={`${arrived}/${arrivalChecklist.length}`} onOpen={() => onOpenScreen('arrival')} />
              <TopicRow icon={Shield} label={t('emergencyContacts')} value={String(emergencyContacts.length)} onOpen={() => onOpenScreen('contacts')} />
            </nav>
          </section>
        </div>
      )}

      {screen === 'packing' && (
        <div className="ui-card">
          {packingList.map((item) => (
            <ChecklistRow
              key={item.id}
              done={item.is_packed}
              title={item.item}
              note={item.category}
              onToggle={() => void handleTogglePackingItem(item)}
            />
          ))}
          <AddRow label={t('add')} onAdd={handleAddPackingItem} />
        </div>
      )}

      {screen === 'arrival' && (
        <div className="ui-card">
          {arrivalChecklist.map((step) => (
            <ChecklistRow
              key={step.id}
              done={step.is_completed}
              title={step.step}
              onToggle={() => void handleToggleArrivalStep(step)}
            />
          ))}
          <AddRow label={t('add')} onAdd={handleAddArrivalStep} />
        </div>
      )}

      {screen === 'contacts' && (
        <div className="ui-card">
          {emergencyContacts.map((contact) => (
            <div key={contact.id} className="ui-list-row">
              <span className="ui-list-main">
                <span className="ui-list-title">{contact.name}</span>
                <span className="ui-list-desc">{contact.type}</span>
              </span>
              <span className="ui-list-value">{contact.phone}</span>
            </div>
          ))}
          <AddRow label={t('add')} onAdd={handleAddEmergencyContact} />
        </div>
      )}
    </motion.div>
  );
};
