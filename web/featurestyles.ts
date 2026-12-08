// Styles of single features (web/css/*.css), one file each so changes do not collide in styles.css. They must load
// after styles.css: main.tsx imports this module after it. (A glob right in main.tsx is hoisted above every import
// there, so its files would load first and styles.css would win over them.)
import.meta.glob('./css/*.css', { eager: true });
