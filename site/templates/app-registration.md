# 스토어 앱 등록 양식

[앱 등록 JSON 양식](./app-registration.template.json)을 복사하고 예시 값을 실제 앱 정보로 바꿔요.

1. `slug`는 다른 앱과 겹치지 않는 영문 소문자, 숫자, 하이픈으로 정해요. 이 값으로 `/products/<slug>` 주소가 만들어져요.
2. 아이콘과 앱 화면 이미지를 `site/public/products/<slug>/`에 넣어요. JSON에서는 `/static/products/<slug>/파일명`으로 연결하고 이미지의 실제 픽셀 크기를 넣어요.
3. 주요 기능은 짧은 제목과 한두 문장으로 써요. 자주 쓰는 기능을 앞에 두고, 실제 앱에 표시되는 버튼 이름을 사용해요. 앱 화면에는 짧은 캡션을 붙이고, 대체 텍스트에는 화면에 보이는 내용을 적어요.
4. 지원하는 운영체제만 `platforms`에 넣어요. Windows를 지원하면 `windows` 항목을 추가해요. GitHub 릴리스에 올린 파일명과 `assetMap`의 키를 정확히 맞추고, 플랫폼마다 대표 다운로드 파일 하나에 `primary: true`를 붙여요.
5. 완성한 JSON 객체를 `site/catalog.json`의 `products` 배열 끝에 추가해요. 공개 GitHub 릴리스가 준비되면 `site`에서 `npm run sync -- <slug>`를 실행해 버전과 다운로드 정보를 채워요.
6. `site`에서 `npm test`와 `npm start`를 실행해요. 홈에서 검색이 되는지, 상세 페이지에서 앱 화면과 기능, 운영체제별 다운로드가 표시되는지 확인해요.

타이머 기능 설명은 macOS 앱에서 기본 화면과 작게 보기 전환, 설정, 단축키 탭을 확인한 뒤 공통 화면 코드와 macOS·Windows 구현을 대조해 정리했어요.
