INSERT INTO lessons (app_level, grade, stream, subject, week_label, title, title_fr, badge_char, html_body, html_body_fr, interactive_json, is_published)
VALUES
(
  'primary',
  '1AF',
  '',
  'اللغة العربية',
  'الأسبوع 1',
  'حرف الألف (أ) وحرف الگاف (گ)',
  'La lettre Alif (أ) et Gaf (گ)',
  'گ',
  '<h3>أهداف الدرس</h3><p>يتعرف التلميذ على رسم ونطق حرف <strong>الألف (أ)</strong> وحرف <strong>الگاف (گ)</strong> في أول ووسط وآخر الكلمة.</p><ul><li>أمثلة: أرنب، أسد، گمر، گلم.</li><li>استخدم لوحة الرسم التفاعلية أدناه لتتبع الحرف بإصبعك.</li></ul>',
  '<h3>Objectifs de la leçon</h3><p>L''élève apprend à reconnaître et tracer la lettre <strong>Alif (أ)</strong> et la lettre <strong>Gaf (گ)</strong>.</p><ul><li>Exemples : أرنب، أسد، گمر.</li><li>Utilisez le tableau interactif ci-dessous pour tracer la lettre.</li></ul>',
  '{"mode":"trace","guideChar":"گ","hintAr":"ارسم حرف الگاف (گ) متبعاً النقاط","hintFr":"Tracez la lettre Gaf (گ) en suivant le modèle"}',
  1
),
(
  'college',
  '4AS / BEPC',
  'BEPC',
  'الرياضيات',
  'الأسبوع 3',
  'مبرهنة فيتاغورس وتطبيقاتها في المثلث القائم',
  'Théorème de Pythagore et applications',
  '∑',
  '<h3>نص المبرهنة</h3><p>في كل مثلث قائم الزاوية، مربع طول الوتر يساوي مجموع مربعي طولي الضلعين القائمين:</p><p dir="ltr" style="font-weight:700;font-size:1.15em;">BC² = AB² + AC²</p><ul><li>مثال تطبيقي: إذا كان AB = 3 cm و AC = 4 cm فإن BC = 5 cm.</li></ul>',
  '<h3>Énoncé du théorème</h3><p>Dans un triangle rectangle, le carré de l''hypoténuse est égal à la somme des carrés des deux autres côtés :</p><p style="font-weight:700;font-size:1.15em;">BC² = AB² + AC²</p><ul><li>Exemple : si AB = 3 cm et AC = 4 cm alors BC = 5 cm.</li></ul>',
  '{"mode":"geometry","shape":"right_triangle","a":3,"b":4,"c":5,"hintAr":"تأمل المثلث القائم 3-4-5 وجرب الرسم الحر","hintFr":"Observez le triangle rectangle 3-4-5"}',
  1
),
(
  'lycee',
  '7ème',
  'Bac M / SN',
  'الرياضيات',
  'الأسبوع 5',
  'دراسة الدوال العددية والنهايات (التحضير للبكالوريا)',
  'Étude des fonctions numériques et limites (Bac)',
  'ƒ',
  '<h3>مراجعة أساسية للبكالوريا</h3><p>لدراسة تغيرات دالة عددية <strong>f(x)</strong> نتبع المراحل التالية:</p><ol><li>تحديد مجموعة التعريف <strong>D_f</strong>.</li><li>حساب النهايات عند أطراف مجموعة التعريف وتحديد المقاربات.</li><li>حساب الدالة المشتقة <strong>f''(x)</strong> ودراسة إشارتها.</li></ol>',
  '<h3>Révision Baccalauréat</h3><p>Pour étudier les variations d''une fonction numérique <strong>f(x)</strong> :</p><ol><li>Déterminer le domaine de définition <strong>D_f</strong>.</li><li>Calculer les limites aux bornes et identifier les asymptotes.</li><li>Calculer la dérivée <strong>f''(x)</strong> et dresser le tableau de variations.</li></ol>',
  '{"mode":"plot","fn":"x^2 - 2x - 1","hintAr":"تمثيل بياني للدالة التربيعية f(x) = x² - 2x - 1","hintFr":"Courbe représentative de f(x) = x² - 2x - 1"}',
  1
);

INSERT INTO quizzes (lesson_id, app_level, question_ar, question_fr, options_json, correct_index, explanation_ar, explanation_fr)
VALUES
(
  1,
  'primary',
  'أي كلمة تبدأ بحرف الألف (أ)؟',
  'Quel mot commence par la lettre Alif (أ) ?',
  '[{"ar":"أسد","fr":"أسد (Lion)"},{"ar":"كتاب","fr":"كتاب (Livre)"},{"ar":"مدرسة","fr":"مدرسة (École)"}]',
  0,
  'كلمة أسد تبدأ بحرف الألف المهموز (أ).',
  'Le mot أسد commence bien par la lettre أ.'
),
(
  2,
  'college',
  'في مثلث قائم، إذا كان طولا ضلعي الزاوية القائمة 6 و 8، فما طول الوتر؟',
  'Dans un triangle rectangle de côtés 6 et 8, quelle est la longueur de l''hypoténuse ?',
  '[{"ar":"10","fr":"10"},{"ar":"12","fr":"12"},{"ar":"14","fr":"14"}]',
  0,
  'لأن 6² + 8² = 36 + 64 = 100، وجذر 100 يساوي 10.',
  'Car 6² + 8² = 36 + 64 = 100, et √100 = 10.'
),
(
  3,
  'lycee',
  'ما هي مشتقة الدالة f(x) = x² - 2x - 1؟',
  'Quelle est la dérivée de f(x) = x² - 2x - 1 ?',
  '[{"ar":"2x - 2","fr":"2x - 2"},{"ar":"x² - 2","fr":"x² - 2"},{"ar":"2x + 1","fr":"2x + 1"}]',
  0,
  'مشتقة x² هي 2x ومشتقة -2x هي -2 ومشتقة الثابت 0.',
  'La dérivée de x² est 2x, celle de -2x est -2 et celle de -1 est 0.'
);
