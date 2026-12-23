-- #7835: move everything that points at an old-division shadow item to the live
-- item with the same number (owner approval 2026-12-18). The 200 reviewed pairs.
-- No item is retired here and no Style Tracker row or sheet is touched.
--
-- APPLIED DOES NOT MEAN REPOINTED. A pair is moved only while the old key is
-- still absent from ColdLion's item sweep and the new one is on it. Skipped
-- pairs and the previous values are recorded in app.db_data_admin_audit_event
-- (actions 'repoint_saved_for_reversal' and 'repoint_skipped'; reason '#7835').

set lock_timeout = '5s';
set statement_timeout = '180s';

do $repoint$
declare
  v_sweep timestamptz;
  v_operation uuid := gen_random_uuid();
  v_skipped jsonb;
  v_left jsonb := '{}';
  v_count bigint;
  v_why jsonb;
  v_moves jsonb;
  -- old item id -> live item id
  v_map jsonb := '{
    "0714d513-6ac8-4ab6-afb0-028f6b85de67":"0c9b6242-779a-46bc-9c5a-dd7e4346667c",
    "077a416d-6cba-40ea-a491-bb060127d2fc":"14c31c8d-70c5-45ec-aad0-85f44285584c",
    "0af2a163-5059-4434-ab32-19841acb6b85":"b99d6878-5aa9-4305-ad60-0867d3bcde53",
    "0d1493ce-ca3f-4399-bc26-7111e1496e1e":"e74138c9-37d5-4a8d-8734-c8cb27347224",
    "0d90dcc4-96a1-4631-ae14-03cad9e477d3":"b3b5eb68-611f-45ec-9f58-d266f25bbd86",
    "0e3e3607-4415-4cfe-87bd-1bfad23f6c0f":"54ea8fd7-23a3-4823-87e4-74aafd12e8d6",
    "10b46ed1-8276-4b7e-b4cb-89e1108ae725":"0b31771d-5b91-4183-8caa-412051224f1a",
    "11db7de0-6e77-416a-87dd-1640c770e85e":"02799712-57f2-4800-abd0-afb2d3950273",
    "136a9b82-d2f4-4a1a-a08d-8e070f737470":"feb7164e-af5b-4b23-b335-3b6e2b3769b1",
    "143dd8d1-601a-4b1c-8fa2-3024f5fb5591":"e3d44009-11d6-46e2-9d36-2d65254eb9ab",
    "1c029a61-ecd6-45b7-b750-507d25849824":"926a64a9-888f-4740-88ab-bf66704a6105",
    "1c25190d-dd93-44cb-935c-a358a603790f":"6d99982a-7fe5-443e-8dd3-379abb686b41",
    "1d9312be-b95a-48b1-9e58-3dea0981b1a5":"8bc5944e-3025-4f86-81cb-4b540387d771",
    "1e9cb8e1-80a6-423b-ab31-0cbcc089ee70":"f29a6888-5afc-4d55-9aaf-28d050574440",
    "1f5316e0-5f1d-4b29-b7bf-47a2f7b8d90b":"6ed2702b-85ee-492d-9c30-51360cb59f25",
    "20e6e4b0-b9d5-4392-b5fd-110bf0237ddf":"9667b3e1-5817-4e25-943c-9328aee01881",
    "22e59914-31f6-4dd2-a575-f66270d9b9b6":"dcb2971e-ce00-47c5-8bf9-c2d3b6e8f53e",
    "2415ee7d-5f74-488a-b99e-fc427e4ee024":"43573916-084e-4d9e-ab91-f4aea17cce29",
    "244795ef-6e7c-44b3-b218-e42c61fb86d9":"cf5c50d2-bf88-4260-95b7-1981cec66a7e",
    "25e98fdb-e287-41c5-8a7c-f4c2b2c2af31":"b58b1986-a047-4646-95da-e5f5155c5735",
    "26c050a8-5e23-49ea-8165-3c131f495380":"86b02772-79a9-418e-b16f-084d7df6282c",
    "27faf2c1-8ff8-4557-8bde-b93d9799027a":"fd447b17-9fbb-4e43-95a8-6a7b9ed93bbc",
    "283d2ee5-053a-4ea0-ac83-266211669181":"7394b20c-175f-4076-9c98-9c3c82be916c",
    "285d8883-1d58-40e6-bd82-dd0adeecc8d3":"658362e9-a599-4bea-b158-34c505b610b3",
    "2ad9ec1c-fde9-4b33-84b4-1d7e77331f26":"65ceedcc-57d5-4176-9c2a-47504a7ce68c",
    "30c97c6c-6eed-47b3-b833-720ce5bb1bf9":"a8067f80-a2ab-438e-86e7-de8cd6e91f80",
    "31b3af3a-aba1-4041-8234-41a9563a6ae3":"e1c7fd6e-b851-4c97-bb5e-fbf5194197e5",
    "35f7f7f8-4ad5-4a13-a1f5-43687b4df88b":"216d4fd8-1dfb-46f7-952d-aa6e3ecf9125",
    "382657ea-7115-4413-abe9-840b50ad46a1":"8c7e0ca1-4423-4ed6-9822-2fc7406701c2",
    "383c9082-0c94-415f-bf33-265f194784c5":"80937ed5-58c2-40b1-8eaa-1473a64cf3c8",
    "3991f45d-20d7-415d-bf76-499b61cd6f51":"5de43213-6591-403d-aa3e-c8c2989009c0",
    "3b42ccf9-104b-442d-a2dc-f570e0e7d48c":"1a93e7d8-fa87-4ae7-9aba-352ed7c2308d",
    "3bc776f9-c9d3-4756-9ed6-538ba01fb686":"5ef5151d-01e2-4591-9b87-9597a757a2c7",
    "3da6c476-b731-4778-873f-d754d8d20b8a":"08a250d3-8907-42b0-87cc-2a903de4d360",
    "40105b1a-ea1f-4b19-8a3c-afc49d141324":"3b9c8477-7139-464f-97b5-e2f0aed5e602",
    "410af2f8-76c1-47e5-bda7-40bcd9e0e93a":"6775c6cc-6c4a-4ee8-8a73-35f2fdb1cd33",
    "4152d17b-8548-481b-869b-c6e695ad9eb1":"3ad3d291-b93c-49cc-97a0-7c8c9f7b590e",
    "428db4c9-922d-4cee-8d51-5a4a90e40df6":"49c58760-06a8-45e5-ae63-776da7acd38d",
    "42c4c0a0-3992-4c70-84d6-6bcd6b41bf52":"41179b5f-7458-4636-b0f1-985d27d0fc70",
    "44264e16-93ff-46ce-901d-888d594f5b5b":"11c3b1b9-4f75-4612-847d-7ccfae2e2ba3",
    "44e78dfc-abcc-4106-84a4-36faecdff4ab":"13dda311-826c-48cd-8fc3-683c5200bdba",
    "45449367-e1d5-4cac-b60c-63fcc56f410f":"4c7795c8-7856-48a7-9297-f4367629f79f",
    "46101879-586a-47c1-a220-c3c83b17bacc":"13a3d9f0-0e2d-4327-99ba-45954f70a61b",
    "47d71b70-cecd-4516-a3a5-7cd3c78705d5":"457de7b5-b62c-446d-88da-031b80e8e3aa",
    "49011eee-b7f6-40dd-9739-f5dd09a61320":"6b76ca75-2837-442f-b430-661b45c60b6c",
    "49452c81-aab9-4f68-ada3-488641d4f11b":"85f72b7a-6287-4846-af89-3edeabd19b97",
    "4b7f8059-2460-4212-825d-0e730f901592":"0677748c-7465-47c2-bc91-d2d9bdf108b7",
    "4b8b8f53-8100-4518-a241-6ebdb53f3b8c":"bab79297-d24a-4938-9d99-b8a3e41b1d5e",
    "4e9268c3-9539-42ac-9b85-443ca0da8266":"12ade7db-aca5-4916-960c-cc1ede2ceccb",
    "4f92f2b6-432d-41e5-90a4-e86568046b89":"07f54bd9-e80c-4729-821c-ae382de9ffe1",
    "4f9fef77-e70c-4339-a5f7-fa8bf792bbdf":"ae836573-a48a-4db9-935b-2e7fab7ff3fc",
    "503cadd5-1757-458f-8360-19078bcc2076":"4acaaf1d-efcb-485d-b07a-fd4599d970bd",
    "5168d951-f7db-4202-a1cc-222c3eab006b":"473d4d5a-d5b4-4bc3-8afd-a0bd50128de3",
    "54af026d-3f64-443f-b1a9-b5f8d5acb679":"03c147d7-6980-4f19-9318-d31360f3407e",
    "54da768e-b2c0-412b-92c0-5626e119514a":"060abe8d-b2d4-42f4-a0e8-0667a7ef0ae9",
    "56263cc5-90aa-4a24-b3b1-abb3fa7b5a43":"f21be0cf-ffe3-4c77-b8e6-020150113e0e",
    "57392420-6086-4cbe-97bc-abcbf23867a7":"98ba37b1-0c50-4330-b9f2-9c9dfc5db2a6",
    "59c97054-3292-47c1-b282-85286b4d1670":"d9693ccd-af1c-408f-9959-2273515b2b92",
    "5ad02ed7-ad9c-4062-b01b-c767e08ac668":"2bc1a1c0-bb0c-4a95-aa12-f95df66ea331",
    "5be6eb5f-9cab-479c-96e5-631a1ac2492d":"44229b25-e787-4e08-a206-cabd61273217",
    "5c2b89f9-3880-41e2-a21f-786f76a0fbc4":"9cbdc595-aec9-43c8-9b6c-eb5e713bd996",
    "5c8b552d-8ed7-410c-97f8-38a1db57857c":"aba16c43-7f36-4094-9ae8-3f71e7feff04",
    "5d28e506-7953-4704-8d60-03bfcdbf45b2":"0675f8ac-d2e7-49d5-833f-540cdc3ccc61",
    "5d9d6975-bd9a-4ef1-9d51-74b98a895a53":"d38ddcb2-0ea7-4252-9be7-9239d992a2da",
    "5f77edaa-953d-4ef9-92e5-4892162df91f":"4c9b5880-ca81-4482-9b44-acf07654cb2d",
    "5ffba0ba-2321-49e3-a850-1e2d543fff0c":"c7cf6581-ab68-4fa2-ab39-c0365c485d8f",
    "603dbc4a-8c59-4883-a3f9-b9036479a2a4":"3faffac2-aee2-45a1-a511-b25600bdc0a4",
    "606139e8-7568-489d-b6d9-d8c23f7bd005":"c7220e5b-9b9d-4e78-8171-d6f62abc5bec",
    "6297bee9-3bf9-4dd2-a56a-14b2fd62b34d":"a979bfb3-6adf-4b55-846c-f5b5b0dc34b5",
    "6368b0eb-4dde-4333-a6d1-f6aab8b4ec46":"fde8cd63-21b0-41dd-a56d-3da2c33415cb",
    "647a0433-b384-4ea7-86a5-511efecb02c2":"5bf1350e-4dac-47b9-a5db-9bf8005986c6",
    "654df976-2d01-4018-9024-9dcf5d3c10b9":"38165788-9e43-4267-b682-842f805ebb68",
    "65b83970-cb6b-4fc9-ae46-d1ad5607c8bd":"6951bad2-5bd3-484a-a8c2-fc7dbb0911dc",
    "6757fa31-9820-4d40-be70-67a45977a84c":"27f1f665-a0b4-42af-8047-8f93670f6ece",
    "68737baf-0cb9-4e66-8e90-fb618e1c4237":"81640edf-147c-4f55-8548-75a4110f5a65",
    "68cb30f7-b0d3-4b6c-a172-9b7a17afaeb7":"a53de9f9-423a-4c71-8da4-2315eac73da3",
    "6a0217a1-091e-4431-a7f9-bea5c41e546a":"f55b8e6a-8d81-49c8-a094-bf87ff97a169",
    "6a42741e-7363-4634-8392-39986b99ff89":"c10aa793-f40f-46d1-a770-439e11debf6d",
    "6bf45539-5fa8-4c91-ab1d-41ed9e9a0d74":"b22af736-b121-4f02-b251-3efd7d8de2eb",
    "6d8c1d12-e3a8-4254-a86b-b6ba70be32d9":"6638791e-74d1-45ad-b72c-edfffb68e948",
    "6fc9dd98-b115-45aa-8935-5333cbeca3e4":"36abc09a-f140-49da-a818-00290124ecc9",
    "6ff1b7be-9f0c-454e-af92-352ab0886359":"d5368d29-da7a-4f69-b407-b8950ce79077",
    "70284fc9-0930-4821-9791-3226f3d510e7":"731e18df-e9fe-4f75-ba7f-ccf467372bd1",
    "747f0348-d794-4af2-acff-478295ce1fee":"7f8bd096-71c0-43c9-84fc-215a359612d8",
    "76f14d06-ab11-4dc1-912b-e30782298d44":"d8df3101-a88e-46ea-b0ef-473c1ca849be",
    "7955d471-9259-4cab-a929-42256069b8f2":"44c5912c-78a5-4026-b930-de64126e1a98",
    "79b525d4-b427-4f26-8981-13e1b7250193":"ab7ba867-a7b0-4889-b7d7-dfda4362f996",
    "7a9e6d53-d0e4-4b1c-9665-7ac1bb66b125":"28a81934-13dd-437f-8e6c-4a89ba678f21",
    "7e13e5c4-aa5a-400a-be87-bc2b276b8c37":"66a833e4-df71-4220-bff9-0c74bd9842be",
    "7f4ae9de-ab12-4d85-a9c0-adb7f634bd11":"b50b5d08-42f5-4288-a1a8-5523fd40a663",
    "8071d803-de66-4035-8310-8d251c3a6c36":"421fc2e5-3f17-4c47-a698-87e5d7c87fb5",
    "8092861d-abc2-4ef6-9073-2f2bfc9cffb2":"2cd19158-642d-4042-8c46-f58b6893333d",
    "809584cb-fd53-42a6-a296-7cd7ae9ffef3":"4b30e32b-2bef-4a1f-ae47-8c0c7c59a512",
    "80a35591-6519-4c9d-9444-4b3077815407":"b3faa2b8-43c8-4290-afaa-e6b05b20818e",
    "81e72b7c-7ac3-4f1f-a567-a82406eed8b9":"18acf8ae-ac4c-4917-a0f8-066893d811a6",
    "82fb06a4-23cb-43ff-a27b-a06f9be8352f":"b21901fa-01ef-48b4-af01-6c8f1e9b116f",
    "83885537-fe93-40ff-93a0-1dd76f85b686":"df66c264-1514-4433-b7b8-539c8847e942",
    "848b442a-36e2-4b8c-8a07-37cc1ba09899":"9f0d9302-8c1f-4396-9e5e-a47a8a28e470",
    "869f5822-dcdc-4408-908c-28d7acab78b9":"56bb2c18-d32d-42a9-8b96-e2bad9e9eda9",
    "8706ee4d-b19e-4ac7-b79c-931bfff1e759":"0732a3c3-f32d-4078-a0d8-0ca4602e8b19",
    "889ce6c9-3175-4734-8e6a-2d59c8b0b099":"83ce5189-292f-46ff-b249-309c082e821f",
    "890eeaa0-c34a-48fe-9777-aa7e0e494494":"51ec4c99-3886-4b53-96db-863dedf822d3",
    "8ad9fa8c-e4e0-418a-94ee-92a32b5c92dd":"e43af6ac-9b17-428c-af06-5d1fd9a8c2e4",
    "8cfe5661-fc8e-4ee5-96ed-4309ad239bcc":"4f8a99af-9fd6-479a-9abd-64409e715cac",
    "8e12e224-aa8c-4b81-884f-046f85011b14":"ec28f758-4eef-4ccc-9406-3e3462de56cd",
    "9107e9f6-674b-41aa-96dd-57ea11350726":"45fae63a-540d-4e51-99fc-bde13a315cf4",
    "91976fba-8c49-45d9-8a44-2efa2f855820":"fa415525-45f0-472b-8db8-ccbfedcb9cbf",
    "91b52130-d37f-42ff-8bdc-365d1b806001":"4200166d-1ee3-420c-b3b8-d9eb2773f31c",
    "93651a0e-7d3f-4c53-8b73-77126938c9fb":"4c3f5ca8-c41b-43bd-afc3-852b10c89ca0",
    "94fa2a8b-c43b-439c-86d1-f154c80eb80c":"ffbdc4d8-8bbf-4d49-9508-0d3580387f54",
    "9a098bbc-6abe-4ac1-bb5d-4c6b1ea4b7ca":"85a9a686-8fd8-4953-bf07-955a90bd6d13",
    "a0d3652a-5f4a-4024-84d5-d2a67425440b":"eb1c4b3d-2498-4efe-804e-71fdb7c4c0e8",
    "a5c9c9a1-3b4c-44c0-bb7b-a201693de8d6":"1f1b7175-4edd-45b3-af1c-65213ae045ce",
    "a6e956fd-8138-4038-991d-2b21609e325a":"326d85b5-a789-4394-8ff9-8af07887c5e0",
    "aa544d47-fe22-44ae-b497-122742c5466b":"dcd7ee0d-2f4d-4c3f-ba2f-a60445cea3a9",
    "ae3a9a6c-168c-4ea0-82a9-302a3849b2c4":"c75d91f2-0c2f-4f59-8d53-29da57a1c65c",
    "af7c017a-7af8-4fa4-b9e5-3603beb2fc4a":"31ff7a29-3b12-4a35-9dbe-8281291f1b48",
    "b03eb70e-fbbc-4482-9ebf-af1de72539fd":"25e3aab2-ed1b-41a5-bd1d-cae748c92574",
    "b1a3f50e-2d8c-4b42-8d88-df5f3f32f27a":"146a452f-51a5-40d1-b578-505d4be378b2",
    "b211a145-9a40-4a70-b167-6abe6bc51110":"a1909e15-fa12-4209-a8e9-a7ef093102ef",
    "b43eeb16-44fb-4339-9ebc-96e7dd353e97":"81b1d154-1d25-442c-b4d0-751259f8f9dd",
    "b470b853-6b42-493a-b6b4-1fa209c9e13e":"5d5904aa-e9e5-4a98-b296-a44367ea4184",
    "b50a5717-7254-4dff-a5c6-193d4c0e0312":"36bd02d7-1abb-46aa-8c69-861e5904157f",
    "b58fee00-e6ca-4f44-b3cd-1219e610dc80":"3fe8e015-4430-4ea4-97c0-18afe9b80573",
    "b62cf138-c575-42ba-965c-a468a3199506":"043b783c-554b-4cc6-aa7c-4a06718c2f13",
    "b845ef57-c2d1-4856-9261-383b1f48c06a":"f3838f96-68c2-4e9d-932c-ca573c8e1ecd",
    "bb5485a1-3374-4382-bc13-c87d4ccace63":"9d07f57d-0977-4d8d-bdf5-02af60d1bba5",
    "bb69505d-80ff-4b33-beb6-721abc259cde":"7e5411c6-31b9-4022-8370-9dbffc994b16",
    "bca18c99-7263-41e7-827e-acc400717326":"5ec4eda9-9030-412d-9665-5fe34adf4c3f",
    "bfa413a5-385a-4a8a-82de-0459611cb368":"18fe3b04-a179-43dc-a5d7-3666a8104ef7",
    "c0e72adb-92da-41ed-91f4-94662e9f3f58":"73e23c56-13c8-4e07-ba34-33ab68328d1e",
    "c2182c94-a6cc-4cfc-b87f-a19c7f058da5":"faa13176-bf20-45f2-a459-288b5f8b14ba",
    "c221cad1-509d-494c-aecb-aaca74b17416":"6de24687-e5fe-4c7b-aa37-9bb48e23b37b",
    "c2fa0257-3426-4853-866b-068e30050147":"d8dce264-e3f5-4843-a222-8d688ad5d9f8",
    "c3b760cd-ea39-4370-9615-1c08d37717d4":"77523b4a-1b97-467b-8dc4-64bc923264a5",
    "c7447a5e-d3d9-499b-b4fb-b04507d04471":"4de806ff-b6fd-4987-a437-ff5c083b099a",
    "c786277d-d807-45ed-b600-a94f163a000e":"c181eccf-8428-41c1-84f7-2178c3348b97",
    "c8653b90-fd9c-4c1d-a8e5-ba616f65a6d9":"5a64f9f9-1645-40d2-b04e-e5a2aea04d22",
    "ca67a72b-2224-47c2-bd18-75e722c60150":"70b64ed7-8139-4817-9f3f-3223bb906573",
    "cb432cdf-3342-42e2-97c7-c9c7354a9aee":"4d0a3742-ccb0-40fa-84ec-cc43e6bbf279",
    "cb8ec50b-db24-4352-906f-d628183e1374":"e8eadcd7-30ca-48a4-b5a7-cb9eff985592",
    "cbe73add-3457-4e84-b8a5-c6cd5035e490":"a8144f74-0452-454a-9441-228eda81330b",
    "cc31e295-bf8f-4e3c-9164-6a8a62993541":"bdeb43e6-66e3-4b56-867c-abb3622a6707",
    "cc92f67c-7203-4d96-b3b8-9e27e40b2832":"647a3781-8bc7-40aa-adbc-fd0d9edf8429",
    "cc9b7bfc-551c-4249-b23c-d9ab516fdbae":"c3bd97b5-0ecd-4479-a4ef-7068b47824ba",
    "cd8319f2-2a93-4be2-995f-085214d4ed48":"900ecd46-93ae-4888-be25-8d08a75b99e6",
    "d0124844-ee8e-4302-88f7-15874c8af945":"dfa13dfb-e943-41f6-9520-9f096e550ba0",
    "d1085459-c8ca-4046-95f7-03b76f31bd1a":"aaba55b7-ac5c-4358-a804-602a1bec337c",
    "d293617a-80e2-4c7e-9c12-1dcd41360ad5":"cde80a09-7724-4add-b57a-d96af5230f48",
    "d3b8dc95-a684-4a7c-ac36-ff5983e897e8":"f8892bb6-f746-49de-b7e2-c6b544c21e47",
    "d4631bb1-8ca7-42a6-b383-3f19109cadcd":"b00a7790-77e4-4779-b687-2d3e051b8ba1",
    "d4653215-e260-4ab8-8030-95bea3bd8cbd":"48558781-e3c9-424b-af3f-3ae5ae0fd1ed",
    "d509f1ed-c7d9-4ea5-8fb6-15a81310e73a":"4cd3269c-67cc-4f70-bb92-d2988afc07e7",
    "d6998fe9-f279-4a68-8fc1-a5abf0b3e5e4":"75197435-cbe1-4fff-b7f8-1ac6f2808246",
    "d703aaa7-5625-478b-baf2-660fabc27531":"7a2ea59d-7b1a-4992-b8ff-4bffb1c6531b",
    "d79e2209-8ae5-49d5-af9a-89a2acf602b6":"22e687aa-ecc8-4d55-839c-dc7d2213d4ac",
    "d92242b7-9f02-4e44-a595-2ad62f5d99ca":"d34562e0-193b-420a-91fa-61ad23e29a3a",
    "db9f9352-7b06-4968-942c-5dda3c5687c6":"a9f93210-f317-47f4-9866-a37540ec0523",
    "dbfb0ed8-5477-4232-8066-049eca2d46db":"9d0daa39-86d2-446d-a4b9-f890f2c96351",
    "dd5e58c7-2c3e-40ba-a216-74a934fcf29a":"296a95e2-5c0d-4beb-b15b-56bc9e92fb3c",
    "df4a05e4-c3c7-4358-9c91-6f5f55241d78":"57e322a3-b1cb-4a9a-8dd8-36f279d4f2a4",
    "dfaacf76-190d-4fa8-9227-1fe655077eaa":"e6d3e423-2e57-4470-b005-5a9b4ed0420d",
    "e660a48a-773d-4cba-ac61-b68081866db0":"fb22ff65-db5a-4747-a61a-456ec81970f0",
    "e69c5ae7-6cc3-49c2-bc20-545c9b2758a1":"519ca33d-ae05-4341-a5a2-4fb8305ebf5c",
    "e70f6812-e079-4fb7-a482-8321885859b3":"be715318-03b1-4db2-a359-c3b1767f0240",
    "e79c4736-1d2b-484a-94b0-c677aff22ed9":"644c198e-900b-4077-9cf4-2487f29c23aa",
    "eb5cef8d-ba72-4b74-b9bf-ce40ece6237d":"9f4a6040-9645-4678-90d8-04eac23026ba",
    "eb7435f3-477f-43df-99b0-01b722a3424e":"a18e87e3-2d94-490a-be1f-29ae0b878c12",
    "ee20b501-ae98-45ad-9699-5854126d2925":"9867b7ae-a4d9-4615-b281-1fa535befa5b",
    "ef0898e7-6869-49d6-844d-58231e6f87d5":"33a8b23f-7dd6-4419-96eb-535d78a15dfe",
    "efd10b87-bdda-4ada-992c-c026ee31fb5d":"342007e8-27aa-4f6b-91aa-a6e1217739c9",
    "f3dad58a-eb9f-41d6-a242-8c5feee5f05a":"4839b463-868a-49aa-9a47-6cf48ba421b5",
    "f5241285-b819-4823-8b74-6d6375990fac":"c4c11a2d-4d27-46b7-9e95-93f45fd8c690",
    "f5afcb61-7624-4e7e-9e78-00c749c726f5":"2e508363-f06c-4ff0-80d8-474f52aa04a1",
    "f6eff584-5629-48b0-8f4e-ee9dce10718a":"04b7986d-fe78-419d-874b-3448323ca8e0",
    "f7a68617-29d9-440f-8af8-990b29618849":"188b1088-24ae-4e2d-a4c8-4bd455ab25b2",
    "f7f18b73-662b-47e9-b4dd-639342209749":"16095400-55c0-4e07-88a1-74a00efc3a3d",
    "fa07abe8-ef38-44a8-b3b3-d97eac4a7e85":"eec6e74d-2056-47c3-bf89-4b6cf1bdfd7a",
    "fa19db0e-d2d9-47fb-9e06-0314f70fd302":"f0e7bf38-f34d-4988-98f8-d4ec16e0c122",
    "facabe06-a062-4a4c-ae8d-ba3dadef8bbc":"00311040-dbb0-4d57-a829-dbde29a8c5ae",
    "fc0b68ef-c5f3-4281-bbde-8fc002b52630":"1a07e2ba-7997-432f-be1a-4ff8a3f5140c",
    "fc507a02-2093-4520-b9e4-b5cbf570439c":"ce10f30e-9d82-4154-961d-683d32356388",
    "fc7b57d8-1b22-4605-95a2-ccaedda6e824":"49561989-3b3e-4906-b75b-88766304daaa",
    "fd5e34db-81cb-4853-9e5d-c609aafdfc92":"84a013c7-aeed-4f46-b068-23e0340684f0",
    "fd975937-8854-4b9b-ba7d-6043c08211eb":"94392647-538f-434d-8125-94687ac0205f",
    "ffe30fc7-afac-45a9-9d5a-406f975c7a47":"7fe32bf4-3566-471c-abfd-20d5d69aa1d8",
    "160809d9-ab96-4361-97ea-66114ec81492":"c1da583a-af21-45c7-a40d-9d0985f15a87",
    "18f99a20-b230-488d-844e-5d4ceeb7d570":"282c38c3-0ab3-4daf-8429-f462bd9ee846",
    "1f6f372d-77e5-46af-8ca0-b8d689d88575":"65bb93b9-1e9b-424d-af88-18329524ee28",
    "22130dde-0bb2-4e5c-8383-15bc2f36c926":"3691c07c-9162-40df-8cf7-29c4dc8dce3b",
    "2f522063-a618-4808-afe6-56b2f997121c":"670022d9-8974-4452-b3ef-29e947a54b86",
    "3f426dc3-6e4b-4f42-99ab-270ca2842961":"12de9820-8f68-41d3-8d72-e7454783d16c",
    "42be649c-5002-4493-b914-accf65abe8d3":"29818bdd-6b5a-46d2-aa21-27ef6fce5f1f",
    "69cf11b0-eda5-42e6-8be7-588405e9638d":"fd278608-2407-4c12-badf-54ebcd8a320e",
    "69d99de9-257f-42b9-a1b6-1ad075908f08":"00035237-4720-482e-b133-a460e835e86f",
    "ab0a1d89-8899-4368-9643-0c3898e4e167":"45c66d0e-1e99-43e9-991a-fbfb542fa591",
    "b44806a1-e8d4-4698-9ac5-492032da5cc3":"d6314d90-1641-43c0-84d2-bc9c8f9e5f87",
    "c98191af-d143-41b0-b409-448da35778f8":"ef2f7f85-ceab-4ea4-a0bf-ff522577cd9b",
    "dbbc4867-18bd-4d62-b2d8-6cfbb9c56d58":"e1758fa2-35d7-4426-9433-fa1ef4e358c5",
    "f191fd4a-2828-4f3b-b6f6-dd845fc298ca":"9ebd367b-59b9-4fe2-b794-2eb6e37994c3"
  }';
begin

  if not exists (select 1 from plm.item i join (select m.key::uuid as old_id, m.value::uuid as new_id from jsonb_each_text(v_map) m) p on p.old_id = i.id) then
    raise notice '#7835: this database holds none of the listed items';
    return;
  end if;

  -- The latest day on which most of ColdLion's item list was seen (a full sweep,
  -- never a small catch-up run).
  select date_trunc('day', last_seen_at) into v_sweep
    from coldlion.item_header
   group by 1
  having count(*) * 2 > (select count(*) from coldlion.item_header)
   order by 1 desc
   limit 1;

  select jsonb_agg(jsonb_build_object('old_id', q.old_id, 'new_id', q.new_id, 'why', q.why))
    into v_why
    from (
      select p.old_id, p.new_id,
             case
               when o.id is null or n.id is null then 'item missing'
               when v_sweep is null then 'no full sweep on record'
               when exists (select 1 from coldlion.item_header h
                             where h.company_code || '|' || h.division_code || '|' || h.item_no = o.source_id
                               and h.last_seen_at >= v_sweep - interval '2 days') then 'old key is listed again'
               when not exists (select 1 from coldlion.item_header h
                                 where h.company_code || '|' || h.division_code || '|' || h.item_no = n.source_id
                                   and h.last_seen_at >= v_sweep) then 'new key is not listed'
               when exists (select 1 from plm.designflow_item a
                              join plm.designflow_item b on b.canonical_item_id = p.new_id
                             where a.canonical_item_id = p.old_id) then 'both have a DesignFlow item'
             end as why
        from (select m.key::uuid as old_id, m.value::uuid as new_id from jsonb_each_text(v_map) m) p
        left join plm.item o on o.id = p.old_id
        left join plm.item n on n.id = p.new_id) q
   where q.why is not null;
  v_skipped := v_why;
  if v_why is not null then
    v_map := v_map - array(select w ->> 'old_id' from jsonb_array_elements(v_why) w);
  end if;

  if v_skipped is not null then
    insert into app.db_data_admin_audit_event
      (operation_id, operation_item_key, entity_type, entity_id, action, reason, succeeded, error_code, error_detail)
    values (v_operation, 'skipped', 'item', v_operation, 'repoint_skipped', '#7835 ghost repoint: pairs left unchanged',
            false, 'pair_no_longer_qualifies', jsonb_build_object('pairs', v_skipped));
    raise warning '#7835: % pairs left unchanged', jsonb_array_length(v_skipped);
  end if;

  insert into app.db_data_admin_audit_event
    (operation_id, entity_type, entity_id, action, old_snapshot, reason, succeeded)
  select v_operation, 'item', v_operation, 'repoint_saved_for_reversal', jsonb_build_object(
      'bridge', (select jsonb_agg(jsonb_build_object('id', b.id, 'item', b.plm_item_id))
                   from plm.style_tracker_item_bridge b join (select m.key::uuid as old_id, m.value::uuid as new_id from jsonb_each_text(v_map) m) p on p.old_id = b.plm_item_id),
      'predictions', (select jsonb_agg(jsonb_build_object('id', c.id, 'item', c.plm_item_id, 'external_id', c.external_id))
                        from public.product_category_predictions c join (select m.key::uuid as old_id, m.value::uuid as new_id from jsonb_each_text(v_map) m) p on p.old_id = c.plm_item_id),
      'designflow_items', (select jsonb_agg(jsonb_build_object('id', d.legacy_item_id, 'item', d.canonical_item_id))
                             from plm.designflow_item d join (select m.key::uuid as old_id, m.value::uuid as new_id from jsonb_each_text(v_map) m) p on p.old_id = d.canonical_item_id),
      'order_lines', (select jsonb_agg(jsonb_build_object('id', l.id, 'item', l.item_id))
                        from plm.production_order_line l join (select m.key::uuid as old_id, m.value::uuid as new_id from jsonb_each_text(v_map) m) p on p.old_id = l.item_id),
      'prices', (select jsonb_agg(to_jsonb(x)) from plm.item_price x join (select m.key::uuid as old_id, m.value::uuid as new_id from jsonb_each_text(v_map) m) p on p.old_id = x.item_id),
      'custom_values', (select jsonb_agg(to_jsonb(x)) from plm.item_custom_value x join (select m.key::uuid as old_id, m.value::uuid as new_id from jsonb_each_text(v_map) m) p on p.old_id = x.item_id),
      'merch_groups', (select jsonb_agg(to_jsonb(x)) from plm.item_merch_group x join (select m.key::uuid as old_id, m.value::uuid as new_id from jsonb_each_text(v_map) m) p on p.old_id = x.item_id)),
    '#7835 ghost repoint (owner approval 2026-12-18)', true;

  update plm.style_tracker_item_bridge b set plm_item_id = p.new_id from (select m.key::uuid as old_id, m.value::uuid as new_id from jsonb_each_text(v_map) m) p where b.plm_item_id = p.old_id;
  update public.product_category_predictions c
     set plm_item_id = p.new_id,
         external_id = case when length(c.external_id) - length(replace(c.external_id, '|', '')) = 2
           then split_part(c.external_id, '|', 1) || '|' || (n.raw ->> 'divisionCode') || '|' || split_part(c.external_id, '|', 3)
           else c.external_id end
    from (select m.key::uuid as old_id, m.value::uuid as new_id from jsonb_each_text(v_map) m) p join plm.item n on n.id = p.new_id
   where c.plm_item_id = p.old_id;
  update plm.designflow_item d set canonical_item_id = p.new_id from (select m.key::uuid as old_id, m.value::uuid as new_id from jsonb_each_text(v_map) m) p where d.canonical_item_id = p.old_id;
  update plm.production_order_line l set item_id = p.new_id from (select m.key::uuid as old_id, m.value::uuid as new_id from jsonb_each_text(v_map) m) p where l.item_id = p.old_id;
  -- DesignFlow screens reach these values through the moved record, so prices and
  -- custom values follow it, only where the live item has none and only when the
  -- count is the reviewed one (32 and 43).
  select count(*) into v_count from plm.item_price x join (select m.key::uuid as old_id, m.value::uuid as new_id from jsonb_each_text(v_map) m) p on p.old_id = x.item_id
   where not exists (select 1 from plm.item_price y where y.item_id = p.new_id);
  if v_count = 32 then
    update plm.item_price x set item_id = p.new_id from (select m.key::uuid as old_id, m.value::uuid as new_id from jsonb_each_text(v_map) m) p
     where x.item_id = p.old_id and not exists (select 1 from plm.item_price y where y.item_id = p.new_id);
  else
    v_left := v_left || jsonb_build_object('prices', jsonb_build_object('expected', 32, 'actual', v_count));
  end if;

  select count(*) into v_count from plm.item_custom_value x join (select m.key::uuid as old_id, m.value::uuid as new_id from jsonb_each_text(v_map) m) p on p.old_id = x.item_id
   where not exists (select 1 from plm.item_custom_value y where y.item_id = p.new_id);
  if v_count = 43 then
    update plm.item_custom_value x set item_id = p.new_id from (select m.key::uuid as old_id, m.value::uuid as new_id from jsonb_each_text(v_map) m) p
     where x.item_id = p.old_id and not exists (select 1 from plm.item_custom_value y where y.item_id = p.new_id);
  else
    v_left := v_left || jsonb_build_object('custom_values', jsonb_build_object('expected', 43, 'actual', v_count));
  end if;

  -- Merch-group codes are per division and ColdLion decides them: a row moves only
  -- if it matches what ColdLion holds for the live item in its own division.
  select jsonb_agg(jsonb_build_object('old_id', x.item_id, 'new_id', p.new_id, 'slot', x.slot_number))
    into v_moves
    from plm.item_merch_group x
    join (select m.key::uuid as old_id, m.value::uuid as new_id from jsonb_each_text(v_map) m) p on p.old_id = x.item_id
    join plm.item_import i on i.item_id = p.new_id
   where not exists (select 1 from plm.item_merch_group y where y.item_id = p.new_id)
     and x.merch_group_id is null
     and x.legacy_code = (array[i.merch_group_01, i.merch_group_02, i.merch_group_03,
                                i.merch_group_04, i.merch_group_05, i.merch_group_06])[x.slot_number];
  update plm.item_merch_group x set item_id = m.new_id
    from jsonb_to_recordset(coalesce(v_moves, '[]')) m(old_id uuid, new_id uuid, slot int)
   where x.item_id = m.old_id and x.slot_number = m.slot;

  select jsonb_agg(jsonb_build_object('item', x.item_id, 'slot', x.slot_number, 'code', x.legacy_code))
    into v_skipped
    from plm.item_merch_group x join (select m.key::uuid as old_id, m.value::uuid as new_id from jsonb_each_text(v_map) m) p on p.old_id = x.item_id;
  if v_skipped is not null then
    v_left := v_left || jsonb_build_object('merch_group_rows', v_skipped);
  end if;

  if v_left <> '{}'::jsonb then
    insert into app.db_data_admin_audit_event
      (operation_id, operation_item_key, entity_type, entity_id, action, reason, succeeded, error_code, error_detail)
    values (v_operation, 'values_left', 'item', v_operation, 'repoint_skipped',
            '#7835 ghost repoint: values left on the old item', false, 'values_left_behind', v_left);
    raise warning '#7835: some DesignFlow values left on old items: %', v_left;
  end if;
end
$repoint$;
