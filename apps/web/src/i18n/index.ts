import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import { loadPreferences } from '../preferences/storage';
import { en } from './en';
import { fa } from './fa';

const initialLang = loadPreferences().language;

void i18next.use(initReactI18next).init({
  resources: {
    fa: { translation: fa },
    en: { translation: en },
  },
  lng: initialLang,
  fallbackLng: 'fa',
  interpolation: {
    escapeValue: false,
  },
});

export const i18n = i18next;
