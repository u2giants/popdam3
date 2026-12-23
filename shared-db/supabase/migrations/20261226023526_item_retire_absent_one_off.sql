-- #7835 one-off: items ColdLion no longer lists are made inactive, never deleted
-- (owner ruling 2026-12-22: "our systems should be inactivating (not deleting)
-- items that ColdLion deletes.").
--
-- A fixed list of 229 items, checked live 2026-12-23: seen in ColdLion before and
-- not since 2026-12-09. An item is skipped and recorded when ColdLion lists it
-- again, when it has an order line, quote, sample or licensing step, when it is
-- already inactive or gone, or when it is VSZ66NBNX01 (held, open question).
-- Only plm.item.status changes; DesignFlow item records are not touched.
--
-- To reverse: restore status from old_snapshot of the audit row with action
-- 'one_off_retire_saved_for_reversal'.

set lock_timeout = '5s';
set statement_timeout = '60s';

do $retire$
declare
  v_ids constant uuid[] := array[
    '002fe986-ce24-4cf4-87cf-1c4d921d0bc7',
    '004a98a4-a6ee-46e7-bc4e-40525a6cda24',
    '03983470-6079-4e23-a478-79706270f1e9',
    '03a3b920-767e-4f4d-b895-62dcebb9db9a',
    '067a3bd3-af76-43c2-8b7a-47791b3542da',
    '06fd8534-8c83-456b-8032-85d434d6b3b2',
    '0714d513-6ac8-4ab6-afb0-028f6b85de67',
    '077a416d-6cba-40ea-a491-bb060127d2fc',
    '0af2a163-5059-4434-ab32-19841acb6b85',
    '0d1493ce-ca3f-4399-bc26-7111e1496e1e',
    '0d90dcc4-96a1-4631-ae14-03cad9e477d3',
    '0e3e3607-4415-4cfe-87bd-1bfad23f6c0f',
    '10b46ed1-8276-4b7e-b4cb-89e1108ae725',
    '11db7de0-6e77-416a-87dd-1640c770e85e',
    '13214888-601b-4994-bc4d-bb4d3d9f95e0',
    '136a9b82-d2f4-4a1a-a08d-8e070f737470',
    '143dd8d1-601a-4b1c-8fa2-3024f5fb5591',
    '1a92e708-5865-44ef-be60-357ea6ca08b7',
    '1ad7cbd4-074b-4d77-ab8b-f1a20a82e3ce',
    '1c029a61-ecd6-45b7-b750-507d25849824',
    '1c25190d-dd93-44cb-935c-a358a603790f',
    '1d9312be-b95a-48b1-9e58-3dea0981b1a5',
    '1e9cb8e1-80a6-423b-ab31-0cbcc089ee70',
    '1f5316e0-5f1d-4b29-b7bf-47a2f7b8d90b',
    '20e6e4b0-b9d5-4392-b5fd-110bf0237ddf',
    '21dddac7-28cd-4a92-9d15-4bbf7d319fff',
    '22e59914-31f6-4dd2-a575-f66270d9b9b6',
    '23f7efaa-afb4-4d66-83cd-cab34162b756',
    '2415ee7d-5f74-488a-b99e-fc427e4ee024',
    '244795ef-6e7c-44b3-b218-e42c61fb86d9',
    '2532b072-0bf2-443c-841a-52de5aa90d50',
    '25e98fdb-e287-41c5-8a7c-f4c2b2c2af31',
    '26c050a8-5e23-49ea-8165-3c131f495380',
    '27faf2c1-8ff8-4557-8bde-b93d9799027a',
    '283d2ee5-053a-4ea0-ac83-266211669181',
    '285d8883-1d58-40e6-bd82-dd0adeecc8d3',
    '2ad9ec1c-fde9-4b33-84b4-1d7e77331f26',
    '30c97c6c-6eed-47b3-b833-720ce5bb1bf9',
    '318c585b-9ef9-4dd7-965c-d210cd0a1c28',
    '31b3af3a-aba1-4041-8234-41a9563a6ae3',
    '35f7f7f8-4ad5-4a13-a1f5-43687b4df88b',
    '382657ea-7115-4413-abe9-840b50ad46a1',
    '383c9082-0c94-415f-bf33-265f194784c5',
    '386958c4-976c-4194-9199-2466747ad86e',
    '3991f45d-20d7-415d-bf76-499b61cd6f51',
    '3b42ccf9-104b-442d-a2dc-f570e0e7d48c',
    '3bc776f9-c9d3-4756-9ed6-538ba01fb686',
    '3be525da-fbb1-4af3-9c66-033f45592c5c',
    '3da6c476-b731-4778-873f-d754d8d20b8a',
    '400a45a8-7faa-41c0-ad13-56d861fd44b4',
    '40105b1a-ea1f-4b19-8a3c-afc49d141324',
    '40272025-018e-47d6-9f55-39d8028908b0',
    '410af2f8-76c1-47e5-bda7-40bcd9e0e93a',
    '4152d17b-8548-481b-869b-c6e695ad9eb1',
    '428db4c9-922d-4cee-8d51-5a4a90e40df6',
    '42c4c0a0-3992-4c70-84d6-6bcd6b41bf52',
    '44264e16-93ff-46ce-901d-888d594f5b5b',
    '44e78dfc-abcc-4106-84a4-36faecdff4ab',
    '45449367-e1d5-4cac-b60c-63fcc56f410f',
    '46101879-586a-47c1-a220-c3c83b17bacc',
    '47d71b70-cecd-4516-a3a5-7cd3c78705d5',
    '49011eee-b7f6-40dd-9739-f5dd09a61320',
    '49452c81-aab9-4f68-ada3-488641d4f11b',
    '4b7f8059-2460-4212-825d-0e730f901592',
    '4b8b8f53-8100-4518-a241-6ebdb53f3b8c',
    '4e9268c3-9539-42ac-9b85-443ca0da8266',
    '4f92f2b6-432d-41e5-90a4-e86568046b89',
    '4f9fef77-e70c-4339-a5f7-fa8bf792bbdf',
    '503cadd5-1757-458f-8360-19078bcc2076',
    '5168d951-f7db-4202-a1cc-222c3eab006b',
    '5370fc93-3148-45d9-bfec-8da1291c8d7e',
    '54af026d-3f64-443f-b1a9-b5f8d5acb679',
    '54bf4384-6edf-47a5-96b7-b1490acc2719',
    '54da768e-b2c0-412b-92c0-5626e119514a',
    '56263cc5-90aa-4a24-b3b1-abb3fa7b5a43',
    '57392420-6086-4cbe-97bc-abcbf23867a7',
    '57b622c1-b3a0-414a-8004-c2cfc2569884',
    '59c97054-3292-47c1-b282-85286b4d1670',
    '5ad02ed7-ad9c-4062-b01b-c767e08ac668',
    '5b685189-e531-4e6e-b381-881d1a2be8e6',
    '5be6eb5f-9cab-479c-96e5-631a1ac2492d',
    '5c2b89f9-3880-41e2-a21f-786f76a0fbc4',
    '5c8b552d-8ed7-410c-97f8-38a1db57857c',
    '5d28e506-7953-4704-8d60-03bfcdbf45b2',
    '5d9d6975-bd9a-4ef1-9d51-74b98a895a53',
    '5f77edaa-953d-4ef9-92e5-4892162df91f',
    '5ffba0ba-2321-49e3-a850-1e2d543fff0c',
    '603dbc4a-8c59-4883-a3f9-b9036479a2a4',
    '606139e8-7568-489d-b6d9-d8c23f7bd005',
    '6297bee9-3bf9-4dd2-a56a-14b2fd62b34d',
    '6368b0eb-4dde-4333-a6d1-f6aab8b4ec46',
    '647a0433-b384-4ea7-86a5-511efecb02c2',
    '654df976-2d01-4018-9024-9dcf5d3c10b9',
    '65b83970-cb6b-4fc9-ae46-d1ad5607c8bd',
    '6757fa31-9820-4d40-be70-67a45977a84c',
    '68737baf-0cb9-4e66-8e90-fb618e1c4237',
    '68cb30f7-b0d3-4b6c-a172-9b7a17afaeb7',
    '6a0217a1-091e-4431-a7f9-bea5c41e546a',
    '6a42741e-7363-4634-8392-39986b99ff89',
    '6bf45539-5fa8-4c91-ab1d-41ed9e9a0d74',
    '6d1b29f7-fdc9-4057-a09e-bfb7d1103f27',
    '6d8c1d12-e3a8-4254-a86b-b6ba70be32d9',
    '6fc9dd98-b115-45aa-8935-5333cbeca3e4',
    '6ff1b7be-9f0c-454e-af92-352ab0886359',
    '70284fc9-0930-4821-9791-3226f3d510e7',
    '747f0348-d794-4af2-acff-478295ce1fee',
    '76f14d06-ab11-4dc1-912b-e30782298d44',
    '7955d471-9259-4cab-a929-42256069b8f2',
    '79b525d4-b427-4f26-8981-13e1b7250193',
    '7a9e6d53-d0e4-4b1c-9665-7ac1bb66b125',
    '7e13e5c4-aa5a-400a-be87-bc2b276b8c37',
    '7f4ae9de-ab12-4d85-a9c0-adb7f634bd11',
    '7f79155e-deec-44e6-8af5-61fd2968b01c',
    '8071d803-de66-4035-8310-8d251c3a6c36',
    '8092861d-abc2-4ef6-9073-2f2bfc9cffb2',
    '809584cb-fd53-42a6-a296-7cd7ae9ffef3',
    '80a35591-6519-4c9d-9444-4b3077815407',
    '81e72b7c-7ac3-4f1f-a567-a82406eed8b9',
    '82fb06a4-23cb-43ff-a27b-a06f9be8352f',
    '83885537-fe93-40ff-93a0-1dd76f85b686',
    '848b442a-36e2-4b8c-8a07-37cc1ba09899',
    '869f5822-dcdc-4408-908c-28d7acab78b9',
    '8706ee4d-b19e-4ac7-b79c-931bfff1e759',
    '889ce6c9-3175-4734-8e6a-2d59c8b0b099',
    '890eeaa0-c34a-48fe-9777-aa7e0e494494',
    '89ce992f-867c-40c6-b167-4f3ac1c34337',
    '8ad9fa8c-e4e0-418a-94ee-92a32b5c92dd',
    '8c8c77bb-7924-4419-9f81-fcefe7d947a2',
    '8cfe5661-fc8e-4ee5-96ed-4309ad239bcc',
    '8e12e224-aa8c-4b81-884f-046f85011b14',
    '9107e9f6-674b-41aa-96dd-57ea11350726',
    '91976fba-8c49-45d9-8a44-2efa2f855820',
    '91b52130-d37f-42ff-8bdc-365d1b806001',
    '93651a0e-7d3f-4c53-8b73-77126938c9fb',
    '94fa2a8b-c43b-439c-86d1-f154c80eb80c',
    '9a098bbc-6abe-4ac1-bb5d-4c6b1ea4b7ca',
    '9acde074-fd79-44c2-b0b8-5eeb85117905',
    'a02766c1-2deb-4cfd-9dab-e86116168162',
    'a0d3652a-5f4a-4024-84d5-d2a67425440b',
    'a5c9c9a1-3b4c-44c0-bb7b-a201693de8d6',
    'a6e956fd-8138-4038-991d-2b21609e325a',
    'aa544d47-fe22-44ae-b497-122742c5466b',
    'ae3a9a6c-168c-4ea0-82a9-302a3849b2c4',
    'af7c017a-7af8-4fa4-b9e5-3603beb2fc4a',
    'b03eb70e-fbbc-4482-9ebf-af1de72539fd',
    'b1a3f50e-2d8c-4b42-8d88-df5f3f32f27a',
    'b211a145-9a40-4a70-b167-6abe6bc51110',
    'b43eeb16-44fb-4339-9ebc-96e7dd353e97',
    'b470b853-6b42-493a-b6b4-1fa209c9e13e',
    'b50a5717-7254-4dff-a5c6-193d4c0e0312',
    'b58fee00-e6ca-4f44-b3cd-1219e610dc80',
    'b62cf138-c575-42ba-965c-a468a3199506',
    'b845ef57-c2d1-4856-9261-383b1f48c06a',
    'ba7672cc-52ae-49b2-a31d-5c8deacdd01a',
    'bb5485a1-3374-4382-bc13-c87d4ccace63',
    'bb69505d-80ff-4b33-beb6-721abc259cde',
    'bca18c99-7263-41e7-827e-acc400717326',
    'bfa413a5-385a-4a8a-82de-0459611cb368',
    'bfabc9a0-08bd-4e50-a6cf-fb2c48e258e3',
    'c0e72adb-92da-41ed-91f4-94662e9f3f58',
    'c1dc3d91-a11e-45d5-a7e6-01270ca40e01',
    'c2182c94-a6cc-4cfc-b87f-a19c7f058da5',
    'c221cad1-509d-494c-aecb-aaca74b17416',
    'c2fa0257-3426-4853-866b-068e30050147',
    'c3b760cd-ea39-4370-9615-1c08d37717d4',
    'c4a2bca3-6f53-48f1-b778-703dc55908d3',
    'c7447a5e-d3d9-499b-b4fb-b04507d04471',
    'c786277d-d807-45ed-b600-a94f163a000e',
    'c8653b90-fd9c-4c1d-a8e5-ba616f65a6d9',
    'ca67a72b-2224-47c2-bd18-75e722c60150',
    'ca6b1402-f3ad-4198-a7e3-c00654d2b959',
    'cb432cdf-3342-42e2-97c7-c9c7354a9aee',
    'cb8ec50b-db24-4352-906f-d628183e1374',
    'cbe73add-3457-4e84-b8a5-c6cd5035e490',
    'cc31e295-bf8f-4e3c-9164-6a8a62993541',
    'cc92f67c-7203-4d96-b3b8-9e27e40b2832',
    'cc9b7bfc-551c-4249-b23c-d9ab516fdbae',
    'cd8319f2-2a93-4be2-995f-085214d4ed48',
    'd0124844-ee8e-4302-88f7-15874c8af945',
    'd0bb74ce-ff51-4a4c-809b-efb3ae3d51e6',
    'd1085459-c8ca-4046-95f7-03b76f31bd1a',
    'd2016ff2-5a3a-4195-9bc3-a6764b235f99',
    'd293617a-80e2-4c7e-9c12-1dcd41360ad5',
    'd375b887-c519-49a8-8cc9-e3aa7786f2c9',
    'd3b8dc95-a684-4a7c-ac36-ff5983e897e8',
    'd4050cb4-2bbe-49ec-882b-aa327e3c247d',
    'd4631bb1-8ca7-42a6-b383-3f19109cadcd',
    'd4653215-e260-4ab8-8030-95bea3bd8cbd',
    'd509f1ed-c7d9-4ea5-8fb6-15a81310e73a',
    'd6998fe9-f279-4a68-8fc1-a5abf0b3e5e4',
    'd703aaa7-5625-478b-baf2-660fabc27531',
    'd79e2209-8ae5-49d5-af9a-89a2acf602b6',
    'd92242b7-9f02-4e44-a595-2ad62f5d99ca',
    'db9f9352-7b06-4968-942c-5dda3c5687c6',
    'dbfb0ed8-5477-4232-8066-049eca2d46db',
    'dc7b218e-a9f6-4620-aa12-e44f92bd2584',
    'dd5e58c7-2c3e-40ba-a216-74a934fcf29a',
    'df4a05e4-c3c7-4358-9c91-6f5f55241d78',
    'dfaacf76-190d-4fa8-9227-1fe655077eaa',
    'e12b20c1-5349-4fd3-937c-6f7382b34eeb',
    'e51f30de-3f64-45dd-bd74-d11f8433a29d',
    'e660a48a-773d-4cba-ac61-b68081866db0',
    'e69c5ae7-6cc3-49c2-bc20-545c9b2758a1',
    'e70f6812-e079-4fb7-a482-8321885859b3',
    'e79c4736-1d2b-484a-94b0-c677aff22ed9',
    'e92d9faf-e0c8-42ff-bd04-ae4bc34b024e',
    'eb5cef8d-ba72-4b74-b9bf-ce40ece6237d',
    'eb7435f3-477f-43df-99b0-01b722a3424e',
    'ed26c077-8c5c-4c0a-b3df-d5b96f7a97d8',
    'ee20b501-ae98-45ad-9699-5854126d2925',
    'ef0898e7-6869-49d6-844d-58231e6f87d5',
    'efd10b87-bdda-4ada-992c-c026ee31fb5d',
    'f31df3b9-c662-44cb-9559-72ccd6fc6c5b',
    'f3dad58a-eb9f-41d6-a242-8c5feee5f05a',
    'f5241285-b819-4823-8b74-6d6375990fac',
    'f5afcb61-7624-4e7e-9e78-00c749c726f5',
    'f69fc7f4-13a2-4a1e-af51-929fa11b665e',
    'f6eff584-5629-48b0-8f4e-ee9dce10718a',
    'f7a68617-29d9-440f-8af8-990b29618849',
    'f7f18b73-662b-47e9-b4dd-639342209749',
    'fa07abe8-ef38-44a8-b3b3-d97eac4a7e85',
    'fa19db0e-d2d9-47fb-9e06-0314f70fd302',
    'facabe06-a062-4a4c-ae8d-ba3dadef8bbc',
    'fc0b68ef-c5f3-4281-bbde-8fc002b52630',
    'fc507a02-2093-4520-b9e4-b5cbf570439c',
    'fc7b57d8-1b22-4605-95a2-ccaedda6e824',
    'fd5e34db-81cb-4853-9e5d-c609aafdfc92',
    'fd975937-8854-4b9b-ba7d-6043c08211eb',
    'ffe30fc7-afac-45a9-9d5a-406f975c7a47']::uuid[];
  -- Any sighting from this moment on means ColdLion lists the item again.
  v_since constant timestamptz := '2026-12-10 00:00:00+00';
  v_operation constant uuid := gen_random_uuid();
  v_take uuid[];
  v_skipped jsonb;
  v_changed integer;
begin
  if (select count(distinct x) from unnest(v_ids) x) <> 229 then
    raise exception '#7835: the list is not 229 distinct ids';
  end if;

  if not exists (select 1 from plm.item where id = any (v_ids)) then
    raise notice '#7835: this database holds none of the listed items';
    return;
  end if;

  perform 1 from plm.item where id = any (v_ids) order by id for update;

  select array_agg(q.id) filter (where q.why is null),
         jsonb_agg(jsonb_build_object('id', q.id, 'why', q.why)) filter (where q.why is not null)
    into v_take, v_skipped
    from (
      select l.id, case
          when i.id is null then 'item missing'
          when i.source_id = 'EDGEHOME|CW001|VSZ66NBNX01' then 'held: open question'
          when coalesce(lower(btrim(i.status)), '') = 'inactive' then 'already inactive'
          when exists (select 1 from plm.item_import s
                        where s.company_code || '|' || s.division_code || '|' || s.item_no = i.source_id)
            or exists (select 1 from coldlion.item_header h
                        where h.company_code = split_part(i.source_id, '|', 1)
                          and h.division_code = split_part(i.source_id, '|', 2)
                          and h.item_no = split_part(i.source_id, '|', 3)
                          and h.last_seen_at >= v_since)
            or exists (select 1 from coldlion.item_detail d
                        where d.company_code = split_part(i.source_id, '|', 1)
                          and d.division_code = split_part(i.source_id, '|', 2)
                          and d.item_no = split_part(i.source_id, '|', 3)
                          and d.last_seen_at >= v_since)
            or exists (select 1 from coldlion.sync_run r,
                              jsonb_array_elements(coalesce(r.request_params -> 'orphanedWithoutItemHeader', '[]'::jsonb)) o
                        where r.started_at >= v_since
                          and r.company_code = split_part(i.source_id, '|', 1)
                          and o ->> 'divisionCode' = split_part(i.source_id, '|', 2)
                          and o ->> 'itemNo' = split_part(i.source_id, '|', 3))
            then 'ColdLion lists it again'
          when exists (select 1 from plm.production_order_line x where x.item_id = i.id)
            then 'has an order line'
          when exists (select 1 from plm.rfq_item x where x.item_id = i.id)
            or exists (select 1 from plm.designflow_item d
                         join dflow_prod."RFQItem" x on x."rfqItem_source_item_id"::text = d.legacy_item_id::text
                        where d.canonical_item_id = i.id)
            then 'has a quote'
          when exists (select 1 from plm.designflow_item d
                         join dflow_prod.sample x on x.item_id_fk = d.legacy_item_id
                        where d.canonical_item_id = i.id)
            then 'has a sample'
          when exists (select 1 from plm.licensing_status x
                        where x.item_id = i.id
                           or x.designflow_item_id in (select d.legacy_item_id from plm.designflow_item d
                                                        where d.canonical_item_id = i.id))
            then 'has a licensing step'
        end as why
        from unnest(v_ids) l(id)
        left join plm.item i on i.id = l.id) q;

  insert into app.db_data_admin_audit_event
    (operation_id, entity_type, entity_id, action, old_snapshot, reason, succeeded)
  select v_operation, 'item', v_operation, 'one_off_retire_saved_for_reversal',
         jsonb_build_object('items', coalesce(jsonb_agg(jsonb_build_object(
           'id', i.id, 'source_id', i.source_id, 'status', i.status, 'updated_at', i.updated_at) order by i.id), '[]'::jsonb)),
         '#7835 one-off: ColdLion no longer lists these items (owner ruling 2026-12-22)', true
    from plm.item i
   where i.id = any (v_take);

  update plm.item set status = 'inactive' where id = any (v_take);
  get diagnostics v_changed = row_count;

  if v_skipped is not null then
    insert into app.db_data_admin_audit_event
      (operation_id, operation_item_key, entity_type, entity_id, action, reason, succeeded, error_code, error_detail)
    values (v_operation, 'skipped', 'item', v_operation, 'one_off_retire_skipped',
            '#7835 one-off: items left unchanged', false, 'item_skipped', jsonb_build_object('items', v_skipped));
    raise warning '#7835: % items left unchanged', jsonb_array_length(v_skipped);
  end if;

  if v_changed + coalesce(jsonb_array_length(v_skipped), 0) <> 229 then
    raise exception '#7835: changed % plus skipped % is not 229', v_changed, coalesce(jsonb_array_length(v_skipped), 0);
  end if;
  raise notice '#7835: % items made inactive', v_changed;
end
$retire$;
