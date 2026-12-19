module.exports = {
    content: ['./index.html', './app.js'],
    darkMode: 'class',
    theme: {
        extend: {
            fontFamily: {
                sans: ['"IBM Plex Sans"', 'Helvetica Neue', 'Arial', 'sans-serif'],
                mono: ['"IBM Plex Mono"', 'Courier New', 'monospace'],
            },
            colors: {
                plain: {
                    'bg': '#fafafa', 'card': '#ffffff', 'border': '#eaeaea',
                    'text-main': '#111111', 'text-muted': '#666666', 'text-light': '#999999',
                    'accent': '#0043ce', 'accent-hover': '#002d9c',
                    'dark-bg': '#121212', 'dark-card': '#1a1a1a', 'dark-border': '#2d2d2d',
                    'dark-text-main': '#eeeeee', 'dark-text-muted': '#aaaaaa', 'dark-text-light': '#666666',
                }
            }
        }
    }
};
