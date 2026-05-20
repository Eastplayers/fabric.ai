/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg:            '#111111',
        surface:       '#1c1c1e',
        'surface-2':   '#242426',
        border:        '#2a2a2a',
        accent:        '#7C6DED',
        'accent-light':'#AFA9EC',
        'accent-dark': '#1e1a3a',
        amber:         '#FAC775',
      },
    },
  },
  plugins: [],
}

