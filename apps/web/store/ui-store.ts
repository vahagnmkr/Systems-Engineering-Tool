import { create } from 'zustand';

type UiStore = {
  sidebarOpen: boolean;
  setSidebarOpen: (nextValue: boolean) => void;
};

export const useUiStore = create<UiStore>((set) => ({
  sidebarOpen: true,
  setSidebarOpen: (nextValue) => set({ sidebarOpen: nextValue }),
}));
