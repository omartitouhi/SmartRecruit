import type { ReactNode } from 'react';

function Icon({ off, size = 20, children }: { off?: boolean; size?: number; children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
      {off && <path d="M4 4l16 16" />}
    </svg>
  );
}

interface Props {
  off?: boolean;
  size?: number;
}

export const MicIcon = (props: Props) => (
  <Icon {...props}>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />
  </Icon>
);

export const CameraIcon = (props: Props) => (
  <Icon {...props}>
    <rect x="3" y="6.5" width="12" height="11" rx="2.5" />
    <path d="M15 10.5l6-3v9l-6-3" />
  </Icon>
);

export const ScreenIcon = (props: Props) => (
  <Icon {...props}>
    <rect x="3" y="4.5" width="18" height="12" rx="2" />
    <path d="M8.5 20h7M12 13.5v-6M9.5 10L12 7.5l2.5 2.5" />
  </Icon>
);

export const ChatIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M4 5.5h16v10.5H10l-4.5 3.5V16H4z" />
  </Icon>
);

export const NotesIcon = (props: Props) => (
  <Icon {...props}>
    <rect x="5" y="3.5" width="14" height="17" rx="2" />
    <path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4" />
  </Icon>
);

export const CodeIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M8.5 7.5L4 12l4.500 4.500M15.500 7.500L20 12l-4.500 4.500M13.500 5l-3 14" />
  </Icon>
);

export const HangUpIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M3 14.5c5.5-5 12.500-5 18 0l-2 3-4-1.500v-2.800a10 10 0 0 0-6 0V16l-4 1.500z" />
  </Icon>
);
