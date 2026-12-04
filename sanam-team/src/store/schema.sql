-- قاعدة بيانات فريق سنام. كل جدول بنفس الشكل: أعمدة للبحث + data (jsonb) للتفاصيل.
-- leads: بطاقات الزبائن (status = المرحلة، ref = psid أو comment_id)
-- events: الأحداث الواردة (تعليق، رسالة، نموذج الموقع) وطابور الشغل الداخلي
-- approvals: كل فعل بدو موافقة عبد الرحمن (status: pending | approved | rejected | done)
-- messages: محادثات الزبائن
-- posts: بوستات سما (status: draft | pending | approved | published | failed)
-- tasks: مهام مجدولة (متابعة، تذكير، صيانة)
-- log: سجل كل شي عمله كل موظف وتكلفته
-- team_msgs: غرفة الفريق، رسائل ومهام داخلية بين الموظفين والمدير وعبد الرحمن (ref = المستلم)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['leads','events','approvals','messages','posts','tasks','log','team_msgs'] LOOP
    EXECUTE format('CREATE TABLE IF NOT EXISTS %I (
      id bigserial PRIMARY KEY,
      kind text,
      status text,
      lead_id bigint,
      ref text,
      due_at timestamptz,
      data jsonb NOT NULL DEFAULT ''{}''::jsonb,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )', t);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (status, due_at)', t || '_status_due', t);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (lead_id)', t || '_lead', t);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (ref)', t || '_ref', t);
  END LOOP;
END $$;
